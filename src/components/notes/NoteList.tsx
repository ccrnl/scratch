import { useCallback, useMemo, memo, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { useNotes } from "../../context/NotesContext";
import { onRevealNote, scrollNoteIntoView } from "../../lib/revealNote";
import {
  ListItem,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui";
import { cleanTitle } from "../../lib/utils";
import * as notesService from "../../services/notes";
import { FolderTreeView } from "./FolderTreeView";
import { MoveNoteDialog } from "./MoveNoteDialog";
import {
  PinIcon,
  CopyIcon,
  TrashIcon,
  FolderIcon,
  SettingsIcon,
} from "../icons";
import { ItemConfigDialog } from "./ItemConfigDialog";
import type { Settings, ItemColorConfig } from "../../types/note";

const menuItemClass =
  "px-3 py-1.5 text-sm text-text cursor-pointer outline-none hover:bg-bg-muted focus:bg-bg-muted flex items-center gap-2 rounded-sm";

const menuSeparatorClass = "h-px bg-border my-1";

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  const now = new Date();

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfYesterday = new Date(startOfToday.getTime() - 86400000);

  if (date >= startOfToday) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  if (date >= startOfYesterday) {
    return "Yesterday";
  }

  const daysAgo =
    Math.floor((startOfToday.getTime() - date.getTime()) / 86400000) + 1;
  if (daysAgo <= 6) {
    return `${daysAgo} days ago`;
  }

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// Memoized note item component (used in flat list)
interface NoteItemProps {
  id: string;
  title: string;
  preview?: string;
  modified: number;
  isSelected: boolean;
  isMultiSelected: boolean;
  isPinned: boolean;
  onSelect: (id: string, event: React.MouseEvent) => void;
  depth?: number;
  showFolderPrefix?: boolean;
}

export const NoteItem = memo(function NoteItem({
  id,
  title,
  preview,
  modified,
  isSelected,
  isMultiSelected,
  isPinned,
  onSelect,
  depth,
  showFolderPrefix = true,
}: NoteItemProps) {
  const ref = useRef<HTMLDivElement>(null);
  const handleClick = useCallback(
    (event: React.MouseEvent) => onSelect(id, event),
    [onSelect, id],
  );

  useEffect(() => {
    if (isSelected) {
      ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [isSelected]);

  const folder =
    showFolderPrefix && id.includes("/")
      ? id.substring(0, id.lastIndexOf("/"))
      : null;
  const displayPreview = folder
    ? preview
      ? `${folder}/ · ${preview}`
      : `${folder}/`
    : preview;

  return (
    <div
      ref={ref}
      data-note-id={id}
      style={depth != null ? { paddingLeft: `${depth * 12}px` } : undefined}
    >
      <ListItem
        title={cleanTitle(title)}
        subtitle={displayPreview}
        meta={formatDate(modified)}
        isSelected={isSelected}
        isMultiSelected={isMultiSelected}
        isPinned={isPinned}
        onClick={handleClick}
      />
    </div>
  );
});

// Note item wrapped with Radix context menu
interface NoteItemWithMenuProps {
  id: string;
  title: string;
  preview?: string;
  modified: number;
  isSelected: boolean;
  isMultiSelected: boolean;
  isPinned: boolean;
  onSelect: (id: string, event: React.MouseEvent) => void;
  onPin: (id: string) => Promise<void>;
  onUnpin: (id: string) => Promise<void>;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string) => void;
  onRefreshSettings: () => Promise<void> | void;
  onConfigure: (id: string, name: string) => void;
}

const NoteItemWithMenu = memo(function NoteItemWithMenu({
  id,
  title,
  preview,
  modified,
  isSelected,
  isMultiSelected,
  isPinned,
  onSelect,
  onPin,
  onUnpin,
  onDuplicate,
  onDelete,
  onMove,
  onRefreshSettings,
  onConfigure,
}: NoteItemWithMenuProps) {
  const handlePin = useCallback(async () => {
    try {
      await (isPinned ? onUnpin(id) : onPin(id));
      await onRefreshSettings();
    } catch (error) {
      console.error("Failed to pin/unpin note:", error);
    }
  }, [id, isPinned, onPin, onUnpin, onRefreshSettings]);

  const handleCopyFilepath = useCallback(async () => {
    try {
      const folder = await notesService.getNotesFolder();
      if (folder) {
        const filepath = `${folder}/${id}.md`;
        await invoke("copy_to_clipboard", { text: filepath });
      }
    } catch (error) {
      console.error("Failed to copy filepath:", error);
    }
  }, [id]);

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div>
          <NoteItem
            id={id}
            title={title}
            preview={preview}
            modified={modified}
            isSelected={isSelected}
            isMultiSelected={isMultiSelected}
            isPinned={isPinned}
            onSelect={onSelect}
          />
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="min-w-44 bg-bg border border-border rounded-md shadow-lg py-1 z-50">
          <ContextMenu.Item className={menuItemClass} onSelect={handlePin}>
            <PinIcon className="w-4 h-4 stroke-[1.6]" />
            {isPinned ? "Unpin" : "Pin"}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onDuplicate(id)}
          >
            <CopyIcon className="w-4 h-4 stroke-[1.6]" />
            Duplicate
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={handleCopyFilepath}
          >
            <CopyIcon className="w-4 h-4 stroke-[1.6]" />
            Copy Filepath
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onMove(id)}
          >
            <FolderIcon className="w-4 h-4 stroke-[1.6]" />
            Move to...
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onConfigure(id, cleanTitle(title))}
          >
            <SettingsIcon className="w-4 h-4 stroke-[1.6]" />
            Configure
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={
              menuItemClass +
              " text-red-500 hover:text-red-500 focus:text-red-500"
            }
            onSelect={() => onDelete(id)}
          >
            <TrashIcon className="w-4 h-4 stroke-[1.6]" />
            Delete
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
});

interface NoteListProps {
  multiSelectedNoteIds: Set<string>;
  setMultiSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  lastClickedNoteId: string | null;
  setLastClickedNoteId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function NoteList({
  multiSelectedNoteIds,
  setMultiSelectedNoteIds,
  lastClickedNoteId,
  setLastClickedNoteId,
}: NoteListProps) {
  const {
    notes,
    selectedNoteId,
    selectNote,
    deleteNotes,
    duplicateNote,
    pinNote,
    unpinNote,
    isLoading,
    searchQuery,
    searchResults,
  } = useNotes();

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [notesToDelete, setNotesToDelete] = useState<string[]>([]);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [noteToMove, setNoteToMove] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Load settings when notes change
  useEffect(() => {
    notesService
      .getSettings()
      .then(setSettings)
      .catch((error) => {
        console.error("Failed to load settings:", error);
      });
  }, [notes]);

  // Calculate pinned IDs set for efficient lookup
  const pinnedIds = useMemo(
    () => new Set(settings?.pinnedNoteIds || []),
    [settings]
  );

  const handleDeleteConfirm = useCallback(async () => {
    if (notesToDelete.length === 0) return;
    try {
      await deleteNotes(notesToDelete);
      setMultiSelectedNoteIds(new Set());
      setNotesToDelete([]);
      setDeleteDialogOpen(false);
    } catch (error) {
      console.error("Failed to delete notes:", error);
    }
  }, [notesToDelete, deleteNotes, setMultiSelectedNoteIds]);

  const openDeleteDialogForNote = useCallback(
    (noteId: string) => {
      const targets =
        multiSelectedNoteIds.has(noteId) && multiSelectedNoteIds.size > 1
          ? Array.from(multiSelectedNoteIds)
          : [noteId];
      setNotesToDelete(targets);
      setDeleteDialogOpen(true);
    },
    [multiSelectedNoteIds],
  );

  const isBatchDelete = notesToDelete.length > 1;
  const deleteTitle = isBatchDelete
    ? `Delete ${notesToDelete.length} notes?`
    : "Delete note?";
  const deleteDescription = isBatchDelete
    ? "This will permanently delete the selected notes and all their content. This action cannot be undone."
    : "This will permanently delete the note and all its content. This action cannot be undone.";

  const openMoveDialogForNote = useCallback((noteId: string) => {
    setNoteToMove(noteId);
    setMoveDialogOpen(true);
  }, []);

  const refreshSettings = useCallback(() => {
    notesService.getSettings().then(setSettings);
  }, []);

  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [configItemPath, setConfigItemPath] = useState("");
  const [configItemName, setConfigItemName] = useState("");

  const handleOpenConfigure = useCallback((id: string, name: string) => {
    setConfigItemPath(id);
    setConfigItemName(name);
    setConfigDialogOpen(true);
  }, []);

  const handleSaveItemColor = useCallback(
    (path: string, config: ItemColorConfig | null) => {
      if (!settings) return;
      const newItemColors = { ...(settings.itemColors ?? {}) };
      if (config) {
        newItemColors[path] = config;
      } else {
        delete newItemColors[path];
      }
      const newSettings = {
        ...settings,
        itemColors: Object.keys(newItemColors).length > 0 ? newItemColors : undefined,
      };
      notesService.updateSettings(newSettings).then(() => {
        setSettings(newSettings);
      });
    },
    [settings],
  );

  const handleRenameNote = useCallback(
    async (oldPath: string, newName: string) => {
      const newId = await notesService.renameNote(oldPath, newName);
      if (selectedNoteId === oldPath) {
        selectNote(newId);
      }
    },
    [selectedNoteId, selectNote],
  );

  // Memoize display items to prevent recalculation on every render
  const displayItems = useMemo(() => {
    if (searchQuery.trim()) {
      return searchResults.map((r) => ({
        id: r.id,
        title: r.title,
        preview: r.preview,
        modified: r.modified,
      }));
    }
    return notes;
  }, [searchQuery, searchResults, notes]);

  const displayNoteIds = useMemo(
    () => displayItems.map((item) => item.id),
    [displayItems],
  );

  const handleNoteSelect = useCallback(
    (noteId: string, event: React.MouseEvent) => {
      const isMeta = event.metaKey || event.ctrlKey;
      const isShift = event.shiftKey;

      if (isShift) {
        const anchor = lastClickedNoteId ?? selectedNoteId;
        let anchorIdx = anchor ? displayNoteIds.indexOf(anchor) : -1;
        if (anchorIdx === -1 && selectedNoteId) {
          anchorIdx = displayNoteIds.indexOf(selectedNoteId);
        }
        const targetIdx = displayNoteIds.indexOf(noteId);

        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const range = new Set(displayNoteIds.slice(start, end + 1));
          if (selectedNoteId) range.add(selectedNoteId);
          setMultiSelectedNoteIds(range);
        }
        return;
      }

      if (isMeta) {
        setMultiSelectedNoteIds((prev) => {
          const next = new Set(prev);
          if (selectedNoteId && !next.has(selectedNoteId)) {
            next.add(selectedNoteId);
          }
          if (next.has(noteId)) {
            next.delete(noteId);
          } else {
            next.add(noteId);
          }
          return next;
        });
        setLastClickedNoteId(noteId);
        return;
      }

      setMultiSelectedNoteIds(new Set([noteId]));
      setLastClickedNoteId(noteId);
      selectNote(noteId);
    },
    [
      displayNoteIds,
      lastClickedNoteId,
      selectedNoteId,
      selectNote,
      setLastClickedNoteId,
      setMultiSelectedNoteIds,
    ],
  );

  // Listen for focus request from editor (when Escape is pressed)
  useEffect(() => {
    const handleFocusNoteList = () => {
      containerRef.current?.focus();
    };

    window.addEventListener("focus-note-list", handleFocusNoteList);
    return () =>
      window.removeEventListener("focus-note-list", handleFocusNoteList);
  }, []);

  useEffect(() => onRevealNote(scrollNoteIntoView), []);

  useEffect(() => {
    const handleRequestDelete = (event: Event) => {
      const customEvent = event as CustomEvent<string>;
      if (!customEvent.detail) return;
      openDeleteDialogForNote(customEvent.detail);
    };

    window.addEventListener("request-delete-note", handleRequestDelete);
    return () =>
      window.removeEventListener("request-delete-note", handleRequestDelete);
  }, [openDeleteDialogForNote]);

  const foldersEnabled = settings?.foldersEnabled === true;
  const isSearching = searchQuery.trim().length > 0;

  if (isLoading && notes.length === 0) {
    return (
      <div className="p-4 text-center text-text-muted select-none">
        Loading...
      </div>
    );
  }

  if (isSearching && displayItems.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-text-muted select-none">
        No results found
      </div>
    );
  }

  if (displayItems.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-text-muted select-none">
        No notes yet
      </div>
    );
  }

  // Show folder tree view when folders enabled and not searching
  if (foldersEnabled && !isSearching) {
    return (
      <>
        <FolderTreeView
          pinnedIds={pinnedIds}
          settings={settings}
          multiSelectedNoteIds={multiSelectedNoteIds}
          setMultiSelectedNoteIds={setMultiSelectedNoteIds}
          lastClickedNoteId={lastClickedNoteId}
          setLastClickedNoteId={setLastClickedNoteId}
          onMoveNote={openMoveDialogForNote}
          onSettingsChange={setSettings}
        />

        <MoveNoteDialog
          open={moveDialogOpen}
          noteId={noteToMove}
          onOpenChange={(open) => {
            setMoveDialogOpen(open);
            if (!open) setNoteToMove(null);
          }}
        />

        {/* Delete confirmation dialog */}
        <AlertDialog
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{deleteTitle}</AlertDialogTitle>
              <AlertDialogDescription>
                {deleteDescription}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDeleteConfirm}>
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        tabIndex={0}
        data-note-list
        className="group/notelist flex flex-col gap-1 p-1.5 outline-none"
      >
        {displayItems.map((item) => (
          <NoteItemWithMenu
            key={item.id}
            id={item.id}
            title={item.title}
            preview={item.preview}
            modified={item.modified}
            isSelected={selectedNoteId === item.id}
            isMultiSelected={multiSelectedNoteIds.has(item.id)}
            isPinned={pinnedIds.has(item.id)}
            onSelect={handleNoteSelect}
            onPin={pinNote}
            onUnpin={unpinNote}
            onDuplicate={duplicateNote}
            onDelete={openDeleteDialogForNote}
            onMove={openMoveDialogForNote}
            onRefreshSettings={refreshSettings}
            onConfigure={handleOpenConfigure}
          />
        ))}
      </div>

      <ItemConfigDialog
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        itemPath={configItemPath}
        itemName={configItemName}
        itemType="note"
        currentConfig={settings?.itemColors?.[configItemPath] ?? null}
        onSave={handleSaveItemColor}
        onRename={handleRenameNote}
      />

      <MoveNoteDialog
        open={moveDialogOpen}
        noteId={noteToMove}
        onOpenChange={(open) => {
          setMoveDialogOpen(open);
          if (!open) setNoteToMove(null);
        }}
      />

      {/* Delete confirmation dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
