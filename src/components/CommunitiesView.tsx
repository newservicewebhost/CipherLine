import { useState, type FormEvent } from 'react';
import {
  ChevronRight,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addSubgroupToCommunity,
  createCommunity,
  leaveOrDeleteCommunity,
  linkExistingGroupToCommunity,
} from '../lib/chatService';
import type { IdentityKeyBundle } from '../lib/crypto';
import type { Community, DirectoryUser, InboxItem } from '../lib/types';
import { Avatar } from './Avatar';

interface CommunitiesViewProps {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  communities: Community[];
  inbox: InboxItem[];
  directory: DirectoryUser[];
  enableGroups?: boolean;
  onOpenChat: (chatId: string) => void;
}

export function CommunitiesView({
  currentUser,
  myKeys,
  communities,
  inbox,
  directory,
  enableGroups = true,
  onOpenChat,
}: CommunitiesViewProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [commName, setCommName] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [selectedPeers, setSelectedPeers] = useState<string[]>([]);
  const [peerSearch, setPeerSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Add / link group modal
  const [managingCommunity, setManagingCommunity] = useState<Community | null>(null);
  const [addMode, setAddMode] = useState<'new' | 'link'>('new');
  const [subTitle, setSubTitle] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);

  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);

  const inboxByChatId = new Map(inbox.map((item) => [item.chatId, item]));
  const availableGroups = inbox.filter((c) => c.type === 'group');

  const filteredContacts = directory.filter(
    (u) =>
      u.displayName.toLowerCase().includes(peerSearch.trim().toLowerCase()) ||
      u.handle.toLowerCase().includes(peerSearch.trim().toLowerCase()),
  );

  const togglePeer = (uid: string) => {
    setSelectedPeers((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid].slice(0, 40),
    );
  };

  const handleCreateCommunity = async (e: FormEvent) => {
    e.preventDefault();
    if (!commName.trim() || creating) return;
    setCreateError('');
    setCreating(true);
    try {
      const peers = directory.filter((u) => selectedPeers.includes(u.uid));
      const created = await createCommunity({
        currentUser,
        myKeys,
        name: commName.trim(),
        description: commDesc.trim(),
        initialMembers: peers,
      });
      setShowCreateModal(false);
      setCommName('');
      setCommDesc('');
      setSelectedPeers([]);
      setPeerSearch('');
      onOpenChat(created.announcementChatId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSubgroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!managingCommunity || !subTitle.trim() || addingGroup) return;
    setAddingGroup(true);
    try {
      const peers = directory.filter((u) =>
        managingCommunity.memberUids.includes(u.uid) && u.uid !== currentUser.uid,
      );
      const chatId = await addSubgroupToCommunity({
        community: managingCommunity,
        currentUser,
        myKeys,
        groupTitle: subTitle.trim(),
        groupDescription: subDesc.trim(),
        peers,
      });
      setManagingCommunity(null);
      setSubTitle('');
      setSubDesc('');
      onOpenChat(chatId);
    } finally {
      setAddingGroup(false);
    }
  };

  const handleLinkExistingGroup = async (chatId: string) => {
    if (!managingCommunity || addingGroup) return;
    setAddingGroup(true);
    try {
      await linkExistingGroupToCommunity(managingCommunity, chatId);
      setManagingCommunity(null);
    } finally {
      setAddingGroup(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto cl-canvas">
      <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6 pb-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b cl-border">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight cl-text">
              Communities
            </h1>
            <p className="text-sm cl-text-muted mt-0.5">
              Organize related groups under one home with an encrypted Announcements room.
            </p>
          </div>
          {enableGroups && (
            <button
              type="button"
              onClick={() => {
                setCreateError('');
                setShowCreateModal(true);
              }}
              className="min-h-[42px] px-4 rounded-xl cl-accent-bg text-xs sm:text-sm font-semibold flex items-center gap-2 self-start whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>New community</span>
            </button>
          )}
        </div>

        {/* Communities List or Empty State */}
        {communities.length === 0 ? (
          <div className="cl-surface border cl-border rounded-3xl p-8 text-center space-y-4 shadow-xs">
            <div className="w-14 h-14 rounded-2xl cl-accent-soft mx-auto flex items-center justify-center">
              <Users className="w-7 h-7 cl-accent-text" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-lg font-bold cl-text">
                Stay connected with a community
              </h2>
              <p className="text-sm cl-text-muted leading-relaxed">
                Communities bring members together in topic-based encrypted groups and make it easy
                to send admin announcements to everyone at once.
              </p>
            </div>
            {enableGroups && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="min-h-[44px] px-6 rounded-xl cl-accent-bg text-sm font-semibold inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Start your community</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {communities.map((comm) => {
              const isCreator = comm.createdBy === currentUser.uid;
              const annInbox = inboxByChatId.get(comm.announcementChatId);
              const linkedItems = comm.linkedChatIds
                .map((id) => ({ id, item: inboxByChatId.get(id) }))
                .filter((entry) => Boolean(entry.item));

              return (
                <section
                  key={comm.communityId}
                  className="cl-surface border cl-border rounded-2xl overflow-hidden shadow-xs"
                >
                  {/* Community Title Header */}
                  <div className="p-4 flex items-center justify-between gap-3 border-b cl-border">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Avatar src={comm.avatarUrl} name={comm.name} size="lg" />
                      <div className="min-w-0">
                        <h2 className="text-base font-bold cl-text truncate">{comm.name}</h2>
                        <p className="text-xs cl-text-muted truncate">
                          {comm.memberCount} member{comm.memberCount === 1 ? '' : 's'}
                          {comm.description ? ` · ${comm.description}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isCreator && enableGroups && (
                        <button
                          type="button"
                          onClick={() => {
                            setManagingCommunity(comm);
                            setAddMode('new');
                          }}
                          className="min-h-[36px] px-3 rounded-lg cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.08] text-xs font-semibold cl-accent-text flex items-center gap-1 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add group</span>
                        </button>
                      )}
                      {confirmLeaveId === comm.communityId ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await leaveOrDeleteCommunity(comm, currentUser.uid);
                            setConfirmLeaveId(null);
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          {isCreator ? 'Confirm Delete' : 'Confirm Exit'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmLeaveId(comm.communityId)}
                          title={isCreator ? 'Delete community' : 'Exit community'}
                          aria-label={isCreator ? 'Delete community' : 'Exit community'}
                          className="min-h-[36px] min-w-[36px] rounded-lg cl-surface-2 border cl-border cl-text-muted hover:text-rose-500 flex items-center justify-center"
                        >
                          {isCreator ? (
                            <Trash2 className="w-3.5 h-3.5" />
                          ) : (
                            <LogOut className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Announcements Group Row */}
                  <div className="divide-y cl-border">
                    <button
                      type="button"
                      onClick={() => onOpenChat(comm.announcementChatId)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center shrink-0">
                          <Megaphone className="w-5 h-5 cl-accent-text" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold cl-text truncate">Announcements</p>
                          <p className="text-xs cl-text-muted truncate">
                            {annInbox ? 'Admin broadcasts to all community members' : 'Open announcement thread'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {annInbox && annInbox.unreadCount > 0 && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full cl-accent-bg text-[11px] font-bold flex items-center justify-center tabular-nums">
                            {annInbox.unreadCount}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 cl-text-subtle" />
                      </div>
                    </button>

                    {/* Linked Subgroups */}
                    {linkedItems.length === 0 ? (
                      <div className="px-4 py-3 text-xs cl-text-subtle flex items-center justify-between">
                        <span>No topic sub-groups linked yet.</span>
                        {isCreator && enableGroups && (
                          <button
                            type="button"
                            onClick={() => {
                              setManagingCommunity(comm);
                              setAddMode('new');
                            }}
                            className="font-semibold cl-accent-text hover:underline"
                          >
                            + Create first group
                          </button>
                        )}
                      </div>
                    ) : (
                      linkedItems.map(({ id, item }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onOpenChat(id)}
                          className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar src={item!.avatarUrl} name={item!.title} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium cl-text truncate">{item!.title}</p>
                              <p className="text-xs cl-text-subtle">Community group</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {item!.unreadCount > 0 && (
                              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full cl-accent-bg text-[11px] font-bold flex items-center justify-center tabular-nums">
                                {item!.unreadCount}
                              </span>
                            )}
                            <ChevronRight className="w-4 h-4 cl-text-subtle" />
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-center gap-2 text-xs cl-text-subtle pt-2">
          <Lock className="w-3.5 h-3.5 cl-accent-text" />
          <span>Every group inside your Communities uses full E2EE room keys</span>
        </div>
      </div>

      {/* Create Community Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cl-surface border cl-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <h2 className="font-display text-base font-bold cl-text">New community</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCommunity} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Community name
                </label>
                <input
                  type="text"
                  value={commName}
                  onChange={(e) => setCommName(e.target.value)}
                  maxLength={100}
                  required
                  placeholder="e.g. Neighborhood Watch or Product Team"
                  className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium cl-text-muted mb-1.5">
                  Description (optional)
                </label>
                <textarea
                  value={commDesc}
                  onChange={(e) => setCommDesc(e.target.value)}
                  maxLength={240}
                  rows={2}
                  placeholder="What is this community about?"
                  className="w-full cl-surface-2 border cl-border rounded-xl px-3.5 py-2.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)] resize-none"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium cl-text-muted">
                  Invite initial members ({selectedPeers.length} selected)
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 cl-text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={peerSearch}
                    onChange={(e) => setPeerSearch(e.target.value)}
                    placeholder="Search contacts..."
                    className="w-full min-h-[38px] cl-surface-2 border cl-border rounded-xl pl-8 pr-3 text-xs cl-text focus:outline-none"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y cl-border border cl-border rounded-xl">
                  {filteredContacts.length === 0 ? (
                    <p className="p-3 text-xs cl-text-subtle text-center">No contacts match.</p>
                  ) : (
                    filteredContacts.map((u) => {
                      const picked = selectedPeers.includes(u.uid);
                      return (
                        <button
                          key={u.uid}
                          type="button"
                          onClick={() => togglePeer(u.uid)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold cl-text truncate">{u.displayName}</p>
                              <p className="text-[11px] cl-text-subtle truncate">@{u.handle}</p>
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs ${
                              picked
                                ? 'cl-accent-bg border-transparent'
                                : 'cl-border cl-surface-2'
                            }`}
                          >
                            {picked ? '✓' : ''}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {createError && <p className="text-xs text-rose-500">{createError}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !commName.trim()}
                  className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold"
                >
                  {creating ? 'Creating...' : 'Create Community'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Link Subgroup Modal */}
      {managingCommunity && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md cl-surface border cl-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
            <div className="px-5 py-4 border-b cl-border flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold cl-text truncate">
                  Add group to {managingCommunity.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setManagingCommunity(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl cl-surface-2 cl-text-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b cl-border flex gap-2">
              <button
                type="button"
                onClick={() => setAddMode('new')}
                className={`flex-1 min-h-[38px] rounded-xl text-xs font-semibold ${
                  addMode === 'new' ? 'cl-accent-bg' : 'cl-surface-2 cl-text-muted border cl-border'
                }`}
              >
                Create new group
              </button>
              <button
                type="button"
                onClick={() => setAddMode('link')}
                className={`flex-1 min-h-[38px] rounded-xl text-xs font-semibold ${
                  addMode === 'link' ? 'cl-accent-bg' : 'cl-surface-2 cl-text-muted border cl-border'
                }`}
              >
                Add existing group
              </button>
            </div>

            {addMode === 'new' ? (
              <form onSubmit={handleCreateSubgroup} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium cl-text-muted mb-1.5">
                    Group subject
                  </label>
                  <input
                    type="text"
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    required
                    maxLength={100}
                    placeholder="e.g. General Discussion or Events"
                    className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium cl-text-muted mb-1.5">
                    Group description
                  </label>
                  <input
                    type="text"
                    value={subDesc}
                    onChange={(e) => setSubDesc(e.target.value)}
                    maxLength={240}
                    placeholder="Optional topic info"
                    className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3.5 text-sm cl-text focus:outline-none focus:border-[var(--cl-accent)]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setManagingCommunity(null)}
                    className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-text-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addingGroup || !subTitle.trim()}
                    className="min-h-[40px] px-5 rounded-xl cl-accent-bg disabled:opacity-50 text-xs font-semibold"
                  >
                    {addingGroup ? 'Adding...' : 'Create & Link Group'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-4 overflow-y-auto space-y-2 max-h-72">
                {availableGroups.filter(
                  (g) =>
                    g.chatId !== managingCommunity.announcementChatId &&
                    !managingCommunity.linkedChatIds.includes(g.chatId),
                ).length === 0 ? (
                  <p className="text-xs cl-text-muted text-center py-6">
                    All of your existing groups are already linked.
                  </p>
                ) : (
                  availableGroups
                    .filter(
                      (g) =>
                        g.chatId !== managingCommunity.announcementChatId &&
                        !managingCommunity.linkedChatIds.includes(g.chatId),
                    )
                    .map((g) => (
                      <button
                        key={g.chatId}
                        type="button"
                        disabled={addingGroup}
                        onClick={() => handleLinkExistingGroup(g.chatId)}
                        className="w-full px-3.5 py-2.5 rounded-xl cl-surface-2 border cl-border hover:border-[var(--cl-accent)] flex items-center justify-between gap-3 text-left"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={g.avatarUrl} name={g.title} size="sm" />
                          <span className="text-sm font-medium cl-text truncate">{g.title}</span>
                        </div>
                        <span className="text-xs font-semibold cl-accent-text shrink-0">+ Link</span>
                      </button>
                    ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
