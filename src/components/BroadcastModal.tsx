import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  compressImageIfNeeded,
  createBroadcastList,
  deleteBroadcastList,
  fetchDiscoverableUsers,
  sendBroadcastMessage,
  updateBroadcastList,
} from '../lib/chatService';
import type { IdentityKeyBundle } from '../lib/crypto';
import type { BroadcastList, DirectoryUser } from '../lib/types';
import { Avatar } from './Avatar';

interface BroadcastModalProps {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  broadcasts: BroadcastList[];
  blockedUids?: Set<string>;
  ensureRoomKeyForChat: (chatId: string) => Promise<CryptoKey>;
  onClose: () => void;
}

export function BroadcastModal({
  currentUser,
  myKeys,
  broadcasts,
  blockedUids,
  ensureRoomKeyForChat,
  onClose,
}: BroadcastModalProps) {
  const [view, setView] = useState<'list' | 'form' | 'compose'>('list');
  const [editingList, setEditingList] = useState<BroadcastList | null>(null);
  const [activeBroadcast, setActiveBroadcast] = useState<BroadcastList | null>(null);

  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [search, setSearch] = useState('');

  // Form state
  const [listName, setListName] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [savingList, setSavingList] = useState(false);
  const [formError, setFormError] = useState('');

  // Compose broadcast state
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastImg, setBroadcastImg] = useState('');
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchDiscoverableUsers(currentUser.uid)
      .then((list) => {
        if (active) setUsers(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingUsers(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser.uid]);

  const userById = useMemo(() => {
    const map = new Map<string, DirectoryUser>();
    for (const u of users) map.set(u.uid, u);
    return map;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => !blockedUids?.has(u.uid))
      .filter(
        (u) =>
          !q ||
          u.displayName.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q),
      );
  }, [users, blockedUids, search]);

  const openCreateForm = () => {
    setEditingList(null);
    setListName('');
    setSelectedUids([]);
    setSearch('');
    setFormError('');
    setView('form');
  };

  const openEditForm = (bc: BroadcastList) => {
    setEditingList(bc);
    setListName(bc.name);
    setSelectedUids(bc.recipientUids);
    setSearch('');
    setFormError('');
    setView('form');
  };

  const openCompose = (bc: BroadcastList) => {
    setActiveBroadcast(bc);
    setBroadcastText('');
    setBroadcastImg('');
    setSendResult('');
    setFormError('');
    setView('compose');
  };

  const toggleUid = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleSaveList = async (e: FormEvent) => {
    e.preventDefault();
    if (savingList) return;
    if (selectedUids.length === 0) {
      setFormError('Select at least 1 recipient.');
      return;
    }
    setSavingList(true);
    setFormError('');
    try {
      if (editingList) {
        await updateBroadcastList(
          currentUser.uid,
          editingList.broadcastId,
          listName || 'Broadcast List',
          selectedUids,
        );
      } else {
        await createBroadcastList(
          currentUser.uid,
          listName || `Broadcast (${selectedUids.length})`,
          selectedUids,
        );
      }
      setView('list');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save broadcast list.');
    } finally {
      setSavingList(false);
    }
  };

  const handlePickPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageIfNeeded(file);
      setBroadcastImg(dataUrl);
    } catch {
      setFormError('Could not process selected photo.');
    }
  };

  const handleSendBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBroadcast || sending) return;
    const cleanText = broadcastText.trim();
    if (!cleanText && !broadcastImg) return;
    setSending(true);
    setFormError('');
    setSendResult('');
    try {
      const res = await sendBroadcastMessage({
        currentUser,
        myKeys,
        broadcast: activeBroadcast,
        kind: broadcastImg ? 'image' : 'text',
        payload: broadcastImg
          ? {
              text: cleanText,
              dataUrl: broadcastImg,
              fileName: 'broadcast-photo.jpg',
              fileMime: 'image/jpeg',
            }
          : { text: cleanText },
        blockedUids,
        getRoomKey: ensureRoomKeyForChat,
      });
      setBroadcastText('');
      setBroadcastImg('');
      setSendResult(
        `Delivered privately to ${res.deliveredCount} recipient${res.deliveredCount === 1 ? '' : 's'}${res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : ''}.`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Broadcast failed.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[90dvh] shadow-2xl"
      >
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handlePickPhoto}
        />

        {/* Header */}
        <div className="px-5 py-4 border-b cl-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {view !== 'list' && (
              <button
                type="button"
                onClick={() => setView('list')}
                aria-label="Back to broadcast lists"
                className="min-h-[36px] min-w-[36px] rounded-xl cl-text-muted hover:cl-text flex items-center justify-center"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <Megaphone className="w-4 h-4 cl-accent-text shrink-0" />
            <h3 className="font-display text-base font-bold cl-text truncate">
              {view === 'list'
                ? 'Broadcast Lists'
                : view === 'form'
                  ? editingList
                    ? 'Edit Broadcast List'
                    : 'New Broadcast List'
                  : activeBroadcast?.name || 'Send Broadcast'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close broadcasts"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {view === 'list' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs cl-text-muted leading-relaxed">
                Send one encrypted message to multiple contacts privately as separate 1:1 chats.
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="min-h-[38px] px-3.5 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>New List</span>
              </button>
            </div>

            {broadcasts.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-2xl cl-surface-2 border cl-border space-y-2.5">
                <Megaphone className="w-7 h-7 cl-accent-text mx-auto" />
                <p className="text-sm font-semibold cl-text">No broadcast lists yet</p>
                <p className="text-xs cl-text-muted max-w-xs mx-auto leading-relaxed">
                  Create a Broadcast List to announce updates to multiple people privately without
                  starting a group.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {broadcasts.map((bc) => {
                  const recipientNames = bc.recipientUids
                    .map((uid) => userById.get(uid)?.displayName)
                    .filter(Boolean)
                    .slice(0, 3)
                    .join(', ');
                  return (
                    <div
                      key={bc.broadcastId}
                      className="p-3.5 rounded-2xl cl-surface-2 border cl-border space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold cl-text truncate">{bc.name}</p>
                          <p className="text-xs cl-text-muted truncate">
                            {bc.recipientCount} recipient{bc.recipientCount === 1 ? '' : 's'}
                            {recipientNames ? ` · ${recipientNames}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditForm(bc)}
                            title="Edit list"
                            aria-label={`Edit ${bc.name}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteBroadcastList(currentUser.uid, bc.broadcastId)}
                            title="Delete list"
                            aria-label={`Delete ${bc.name}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {bc.lastBroadcastText && (
                        <p className="text-xs cl-text-subtle truncate">
                          Last sent: {bc.lastBroadcastText}
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={() => openCompose(bc)}
                        className="w-full min-h-[38px] px-3 rounded-xl cl-accent-soft border border-emerald-500/30 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Broadcast Message</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === 'form' && (
          <form onSubmit={handleSaveList} className="flex-1 overflow-y-auto p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium cl-text-muted mb-1.5">List Name</label>
              <input
                type="text"
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                maxLength={100}
                placeholder="e.g. Family Updates, Team Announcements"
                className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3.5 text-sm cl-text placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs cl-text-muted">
                <span>Select Recipients</span>
                <span className="font-mono tabular-nums cl-accent-text font-semibold">
                  {selectedUids.length} selected
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search contacts by name or @handle"
                  className="w-full min-h-[40px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl pl-9 pr-3 text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              {loadingUsers ? (
                <p className="text-xs cl-text-muted py-6 text-center">Loading contacts...</p>
              ) : filteredUsers.length === 0 ? (
                <div className="py-6 text-center cl-surface-2 rounded-xl border cl-border">
                  <Users className="w-5 h-5 cl-text-subtle mx-auto mb-1" />
                  <p className="text-xs cl-text-muted">No contacts found.</p>
                </div>
              ) : (
                <div className="divide-y cl-border rounded-xl border cl-surface-2 max-h-60 overflow-y-auto">
                  {filteredUsers.map((person) => {
                    const checked = selectedUids.includes(person.uid);
                    return (
                      <button
                        key={person.uid}
                        type="button"
                        onClick={() => toggleUid(person.uid)}
                        className="w-full min-h-[54px] px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            src={person.avatarUrl}
                            name={person.displayName}
                            size="sm"
                            isOnline={person.isOnline}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium cl-text truncate">
                              {person.displayName}
                            </p>
                            <p className="text-xs cl-text-muted truncate">@{person.handle}</p>
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            checked ? 'cl-accent-bg border-transparent' : 'cl-border'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {formError && <p className="text-xs text-rose-500 dark:text-rose-400">{formError}</p>}

            <div className="flex justify-end gap-2 pt-1 pb-[env(safe-area-inset-bottom)]">
              <button
                type="button"
                onClick={() => setView('list')}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingList || selectedUids.length === 0}
                className="min-h-[40px] px-5 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50"
              >
                {savingList ? 'Saving...' : editingList ? 'Save Changes' : 'Create Broadcast List'}
              </button>
            </div>
          </form>
        )}

        {view === 'compose' && activeBroadcast && (
          <form onSubmit={handleSendBroadcast} className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="p-3 rounded-xl cl-surface-2 border cl-border flex items-center gap-2.5 text-xs cl-text-muted">
              <Lock className="w-4 h-4 cl-accent-text shrink-0" />
              <span>
                Will encrypt and deliver separately to{' '}
                <strong className="cl-text">{activeBroadcast.recipientCount}</strong> contact
                {activeBroadcast.recipientCount === 1 ? '' : 's'}.
              </span>
            </div>

            {broadcastImg && (
              <div className="relative rounded-xl overflow-hidden border cl-border cl-surface-2 max-h-56">
                <img
                  src={broadcastImg}
                  alt="Broadcast attachment preview"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-56 object-contain"
                />
                <button
                  type="button"
                  onClick={() => setBroadcastImg('')}
                  aria-label="Remove photo"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div>
              <textarea
                rows={4}
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                placeholder={
                  broadcastImg ? 'Add an optional caption...' : 'Type your broadcast message...'
                }
                maxLength={2000}
                autoFocus
                className="w-full cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl p-3.5 text-sm cl-text placeholder:text-slate-500 focus:outline-none resize-none"
              />
            </div>

            {formError && <p className="text-xs text-rose-500 dark:text-rose-400">{formError}</p>}
            {sendResult && <p className="text-xs font-medium cl-accent-text">{sendResult}</p>}

            <div className="flex items-center justify-between gap-3 pb-[env(safe-area-inset-bottom)]">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl cl-surface-2 border cl-border hover:opacity-85 text-xs font-medium cl-text flex items-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4 cl-accent-text" />
                <span>{broadcastImg ? 'Change Photo' : 'Attach Photo'}</span>
              </button>

              <button
                type="submit"
                disabled={sending || (!broadcastText.trim() && !broadcastImg)}
                className="min-h-[42px] px-5 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Sending...' : 'Send Broadcast'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
