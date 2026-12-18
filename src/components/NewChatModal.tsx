import { useEffect, useState, type FormEvent } from 'react';
import { Check, Link2, Lock, Search, Users, X } from 'lucide-react';
import {
  createGroupChat,
  createOrGetDirectChat,
  fetchDiscoverableUsers,
  fetchGroupInvitePreview,
  joinGroupViaInviteLink,
  parseGroupInviteInput,
} from '../lib/chatService';
import type { IdentityKeyBundle } from '../lib/crypto';
import type { DirectoryUser, GroupInvite } from '../lib/types';
import { Avatar } from './Avatar';

interface NewChatModalProps {
  mode: 'direct' | 'group';
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  blockedUids?: Set<string>;
  defaultDisappearingSeconds?: number;
  maxGroupMembers?: number;
  onClose: () => void;
  onChatCreated: (chatId: string) => void;
}

const TIMER_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '30 sec', seconds: 30 },
  { label: '5 min', seconds: 300 },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
];

export function NewChatModal({
  mode,
  currentUser,
  myKeys,
  blockedUids,
  defaultDisappearingSeconds = 0,
  maxGroupMembers = 50,
  onClose,
  onChatCreated,
}: NewChatModalProps) {
  const [tab, setTab] = useState<'direct' | 'group'>(mode);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [disappearingSeconds, setDisappearingSeconds] = useState(defaultDisappearingSeconds);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Join Group via Invite Link state
  const [showJoinByLink, setShowJoinByLink] = useState(false);
  const [inviteLinkInput, setInviteLinkInput] = useState('');
  const [invitePrivateD, setInvitePrivateD] = useState('');
  const [invitePreview, setInvitePreview] = useState<GroupInvite | null>(null);
  const [inviteChecking, setInviteChecking] = useState(false);
  const [inviteJoining, setInviteJoining] = useState(false);
  const [inviteError, setInviteError] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchDiscoverableUsers(currentUser.uid)
      .then((list) => {
        if (mounted) setUsers(list);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Could not load contacts.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser.uid]);

  const filteredUsers = users.filter((u) => {
    if (blockedUids?.has(u.uid)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.handle.toLowerCase().includes(q)
    );
  });

  const handleStartDirect = async (peer: DirectoryUser) => {
    setSubmitting(true);
    setError('');
    try {
      const chatId = await createOrGetDirectChat(currentUser, peer, myKeys);
      onChatCreated(chatId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start chat.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleGroupMember = (uid: string) => {
    setSelectedUids((prev) => {
      if (prev.includes(uid)) return prev.filter((id) => id !== uid);
      if (prev.length + 1 >= maxGroupMembers) {
        setError(`Maximum ${maxGroupMembers} members allowed per group.`);
        return prev;
      }
      setError('');
      return [...prev, uid];
    });
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim()) {
      setError('Please enter a group name.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const selectedUsers = users.filter((u) => selectedUids.includes(u.uid));
      const chatId = await createGroupChat(
        currentUser,
        groupTitle,
        groupDesc,
        selectedUsers,
        disappearingSeconds,
        myKeys,
      );
      onChatCreated(chatId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInspectInviteInput = async (rawValue: string) => {
    setInviteLinkInput(rawValue);
    setInviteError('');
    setInvitePreview(null);
    setInvitePrivateD('');
    if (!rawValue.trim()) return;

    const parsed = parseGroupInviteInput(rawValue);
    if (!parsed) {
      setInviteError('Paste a full CipherLine group invite link (including #k=...).');
      return;
    }

    setInviteChecking(true);
    try {
      const preview = await fetchGroupInvitePreview(parsed.inviteCode);
      if (!preview) {
        setInviteError('Invite link not found or expired.');
        return;
      }
      if (preview.revoked) {
        setInviteError('This invite link has been revoked by a group admin.');
        return;
      }
      setInvitePrivateD(parsed.privateKeyD);
      setInvitePreview(preview);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not verify invite link.');
    } finally {
      setInviteChecking(false);
    }
  };

  const handleJoinViaInvite = async () => {
    if (!invitePreview || !invitePrivateD || inviteJoining) return;
    setInviteJoining(true);
    setInviteError('');
    try {
      const chatId = await joinGroupViaInviteLink({
        inviteCode: invitePreview.inviteCode,
        privateKeyD: invitePrivateD,
        currentUser,
        myKeys,
      });
      onChatCreated(chatId);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not join group.');
    } finally {
      setInviteJoining(false);
    }
  };

  const showSelfShortcut =
    tab === 'direct' &&
    (!search.trim() ||
      'you notes vault saved messages'.includes(search.trim().toLowerCase()) ||
      currentUser.displayName.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg cl-surface border cl-border rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[90dvh] shadow-2xl"
      >
        <div className="px-5 py-4 border-b cl-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 cl-accent-text" />
            <h3 className="font-display text-base font-bold cl-text">
              {tab === 'direct' ? 'New Encrypted Chat' : 'New Encrypted Group'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text hover:bg-black/5 dark:hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 cl-surface-2 rounded-xl border cl-border">
            <button
              type="button"
              onClick={() => setTab('direct')}
              className={`min-h-[36px] text-xs font-medium rounded-lg transition-colors ${
                tab === 'direct' ? 'cl-surface cl-text shadow-sm' : 'cl-text-muted'
              }`}
            >
              Direct Chat
            </button>
            <button
              type="button"
              onClick={() => setTab('group')}
              className={`min-h-[36px] text-xs font-medium rounded-lg transition-colors ${
                tab === 'group' ? 'cl-surface cl-text shadow-sm' : 'cl-text-muted'
              }`}
            >
              Group Chat
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateGroup} className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'group' && (
            <div className="space-y-3 pb-3 border-b cl-border">
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Group Name
                </label>
                <input
                  type="text"
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. Design & Engineering"
                  className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3.5 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  maxLength={300}
                  placeholder="Topic or team purpose"
                  className="w-full min-h-[40px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl px-3.5 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <span className="block text-xs font-medium cl-text-muted mb-1.5">
                  Default Disappearing Messages
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {TIMER_OPTIONS.map((opt) => (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => setDisappearingSeconds(opt.seconds)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                        disappearingSeconds === opt.seconds
                          ? 'cl-accent-soft border-emerald-500/50'
                          : 'cl-surface-2 cl-border cl-text-muted'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowJoinByLink((v) => !v)}
                  className="text-xs font-medium cl-accent-text hover:underline flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{showJoinByLink ? 'Hide join by invite link' : 'Have an invite link? Join an existing group'}</span>
                </button>

                {showJoinByLink && (
                  <div className="mt-2.5 p-3 rounded-xl cl-surface-2 border cl-border space-y-2.5">
                    <input
                      type="url"
                      value={inviteLinkInput}
                      onChange={(e) => handleInspectInviteInput(e.target.value)}
                      placeholder="Paste group invite link (?joinInvite=...#k=...)"
                      className="w-full min-h-[38px] cl-surface border cl-border focus:border-emerald-500/60 rounded-xl px-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none"
                    />
                    {inviteChecking && (
                      <p className="text-[11px] cl-text-muted">Checking encrypted invite...</p>
                    )}
                    {inviteError && (
                      <p className="text-[11px] text-rose-500 dark:text-rose-400">{inviteError}</p>
                    )}
                    {invitePreview && (
                      <div className="p-2.5 rounded-xl cl-surface border cl-border flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            src={invitePreview.avatarUrl}
                            name={invitePreview.title}
                            size="sm"
                            isGroup
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold cl-text truncate">
                              {invitePreview.title}
                            </p>
                            <p className="text-[11px] cl-text-muted truncate">
                              {invitePreview.memberCount} member{invitePreview.memberCount === 1 ? '' : 's'} · by {invitePreview.createdByName}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={inviteJoining}
                          onClick={handleJoinViaInvite}
                          className="min-h-[34px] px-3 rounded-lg cl-accent-bg text-xs font-semibold shrink-0 disabled:opacity-50"
                        >
                          {inviteJoining ? 'Joining...' : 'Join Group'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Directory Search */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts by name or @handle"
                className="w-full min-h-[42px] cl-surface-2 border cl-border focus:border-emerald-500/60 rounded-xl pl-9 pr-3 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            {showSelfShortcut && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => onChatCreated(`notes_${currentUser.uid}`)}
                className="w-full min-h-[60px] px-3.5 py-2.5 rounded-xl border cl-border cl-surface-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-center justify-between gap-3 text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    src={currentUser.avatarUrl}
                    name={currentUser.displayName}
                    size="md"
                    isOnline
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium cl-text truncate">
                      {currentUser.displayName} (You)
                    </p>
                    <p className="text-xs cl-text-muted truncate">
                      Message yourself · Personal encrypted vault
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold cl-accent-text shrink-0">Open</span>
              </button>
            )}

            {loading ? (
              <p className="text-xs cl-text-muted py-6 text-center">Loading directory...</p>
            ) : filteredUsers.length === 0 ? (
              <div className="py-8 text-center space-y-2 cl-surface-2 rounded-xl border cl-border px-4">
                <Users className="w-6 h-6 cl-text-subtle mx-auto" />
                <p className="text-sm font-medium cl-text">No other members found yet</p>
                <p className="text-xs cl-text-muted leading-relaxed">
                  Share your app link or sign in from a second Google account on another browser or
                  mobile device to start 1:1 chats, group rooms, and live WebRTC calls.
                  {tab === 'group' && ' You can also create a solo encrypted group right now.'}
                </p>
              </div>
            ) : (
              <div className="divide-y cl-border rounded-xl border cl-surface-2 overflow-hidden">
                {filteredUsers.map((person) => {
                  const checked = selectedUids.includes(person.uid);
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        tab === 'direct'
                          ? handleStartDirect(person)
                          : toggleGroupMember(person.uid)
                      }
                      className="w-full min-h-[60px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          src={person.avatarUrl}
                          name={person.displayName}
                          size="md"
                          isOnline={person.isOnline}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium cl-text truncate">
                            {person.displayName}
                          </p>
                          <p className="text-xs cl-text-muted truncate">
                            @{person.handle} · {person.keyFingerprint.slice(0, 9)}
                          </p>
                        </div>
                      </div>

                      {tab === 'group' ? (
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'cl-accent-bg border-transparent'
                              : 'cl-border bg-transparent'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                      ) : (
                        <span className="text-xs font-semibold cl-accent-text shrink-0">
                          Message
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && <p className="text-xs text-rose-500 dark:text-rose-400">{error}</p>}

          {tab === 'group' && (
            <div className="pt-2 pb-[env(safe-area-inset-bottom)] flex items-center justify-between gap-3">
              <span className="text-xs cl-text-muted tabular-nums">
                {selectedUids.length + 1} participant{selectedUids.length === 0 ? '' : 's'}
              </span>
              <button
                type="submit"
                disabled={submitting || !groupTitle.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl cl-accent-bg disabled:opacity-50 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {submitting ? 'Creating Group...' : 'Create Encrypted Group'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
