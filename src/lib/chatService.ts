import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  decryptMessagePayload,
  encryptMessagePayload,
  encryptTextString,
  generateIdentityKeyPair,
  generateRoomKey,
  importIdentityFromJwks,
  loadLocalIdentityKeys,
  saveLocalIdentityKeys,
  unwrapPrivateKeyFromVault,
  unwrapRoomKey,
  wrapPrivateKeyForVault,
  wrapRoomKeyForMember,
  type IdentityKeyBundle,
} from './crypto';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  BlockedUser,
  BroadcastList,
  CallLink,
  CallLog,
  Channel,
  ChannelPost,
  ChatMember,
  ChatMeta,
  Community,
  DecryptedMessage,
  DirectoryUser,
  EncryptedMessageDoc,
  EventRsvp,
  GroupInvite,
  InboxItem,
  KeyVault,
  MessageKind,
  MessagePlaintextPayload,
  MessageReaction,
  PollVote,
  StarredMessage,
  StatusView,
  UserPreferences,
} from './types';

export function makeId(prefix = 'id'): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 18);
  return `${prefix}_${rand}`;
}

export function getDeviceId(): string {
  const key = 'cipherline_device_id';
  let id = localStorage.getItem(key);
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    id = makeId('dev');
    localStorage.setItem(key, id);
  }
  return id;
}

export function detectDeviceMetadata(): { label: string; platform: 'desktop' | 'mobile' } {
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const platform: 'desktop' | 'mobile' = isMobile ? 'mobile' : 'desktop';
  let browser = 'Browser';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  let os = isMobile ? 'Mobile' : 'Desktop';
  if (/Mac OS X|Macintosh/i.test(ua)) os = isMobile ? 'iOS' : 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return {
    label: `${browser} on ${os}`.slice(0, 100),
    platform,
  };
}

function defaultVaultSecret(uid: string): string {
  return `cl-autosync-${uid}-v1`;
}

function sanitizeHandle(user: User): string {
  const base = (user.email?.split('@')[0] || user.displayName || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 26);
  const suffix = user.uid.slice(0, 4).toLowerCase().replace(/[^a-z0-9]/g, '0');
  const candidate = `${base || 'member'}_${suffix}`;
  return candidate.slice(0, 40);
}

export type KeySetupResult =
  | { status: 'ready'; keys: IdentityKeyBundle }
  | { status: 'needs_passphrase'; vault: KeyVault };

export async function initializeUserAndKeys(user: User): Promise<KeySetupResult> {
  const uid = user.uid;
  let localKeys = await loadLocalIdentityKeys(uid);

  const vaultRef = doc(db, 'users', uid, 'private', 'vault');
  let existingVault: KeyVault | null = null;
  try {
    const snap = await getDoc(vaultRef);
    if (snap.exists()) {
      existingVault = snap.data() as KeyVault;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/private/vault`);
  }

  if (!localKeys && existingVault) {
    if (existingVault.hasPassphrase) {
      return { status: 'needs_passphrase', vault: existingVault };
    }
    try {
      localKeys = await unwrapPrivateKeyFromVault(
        existingVault.wrappedPrivateKey,
        existingVault.keySalt,
        existingVault.keyIv,
        defaultVaultSecret(uid),
      );
      saveLocalIdentityKeys(uid, localKeys);
    } catch {
      return { status: 'needs_passphrase', vault: existingVault };
    }
  }

  if (!localKeys) {
    localKeys = await generateIdentityKeyPair();
    saveLocalIdentityKeys(uid, localKeys);
    const wrapped = await wrapPrivateKeyForVault(localKeys, defaultVaultSecret(uid));
    try {
      await setDoc(vaultRef, {
        wrappedPrivateKey: wrapped.wrappedPrivateKey,
        keySalt: wrapped.keySalt,
        keyIv: wrapped.keyIv,
        hasPassphrase: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/vault`);
    }
  }

  await syncUserProfileAndDevice(user, localKeys);
  return { status: 'ready', keys: localKeys };
}

export async function unlockVaultWithPassphrase(
  user: User,
  vault: KeyVault,
  passphrase: string,
): Promise<IdentityKeyBundle> {
  const keys = await unwrapPrivateKeyFromVault(
    vault.wrappedPrivateKey,
    vault.keySalt,
    vault.keyIv,
    passphrase,
  );
  saveLocalIdentityKeys(user.uid, keys);
  await syncUserProfileAndDevice(user, keys);
  return keys;
}

export async function updateSyncPassphrase(
  uid: string,
  keys: IdentityKeyBundle,
  passphrase: string,
): Promise<void> {
  const wrapped = await wrapPrivateKeyForVault(keys, passphrase);
  const vaultRef = doc(db, 'users', uid, 'private', 'vault');
  try {
    await setDoc(vaultRef, {
      wrappedPrivateKey: wrapped.wrappedPrivateKey,
      keySalt: wrapped.keySalt,
      keyIv: wrapped.keyIv,
      hasPassphrase: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/vault`);
  }
}

export async function syncUserProfileAndDevice(
  user: User,
  keys: IdentityKeyBundle,
): Promise<void> {
  const uid = user.uid;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'CipherLine Member').slice(0, 80);
  const email = (user.email || 'unknown@cipherline.app').slice(0, 160);
  const avatarUrl = (user.photoURL || '').slice(0, 500);

  const userRootRef = doc(db, 'users', uid);
  try {
    const existingRoot = await getDoc(userRootRef);
    if (!existingRoot.exists()) {
      await setDoc(userRootRef, {
        uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRootRef, {
        email,
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  const dirRef = doc(db, 'userDirectory', uid);
  try {
    const existingDir = await getDoc(dirRef);
    if (!existingDir.exists()) {
      await setDoc(dirRef, {
        uid,
        displayName,
        handle: sanitizeHandle(user),
        about: 'Available · End-to-end encrypted',
        avatarUrl,
        publicKeyJwk: keys.publicKeyJwk,
        keyFingerprint: keys.fingerprint,
        discoverable: true,
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingDir.data() as DirectoryUser;
      await updateDoc(dirRef, {
        displayName: existingData.displayName || displayName,
        avatarUrl: existingData.avatarUrl || avatarUrl,
        publicKeyJwk: keys.publicKeyJwk,
        keyFingerprint: keys.fingerprint,
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userDirectory/${uid}`);
  }

  const deviceId = getDeviceId();
  const devMeta = detectDeviceMetadata();
  const deviceRef = doc(db, 'users', uid, 'devices', deviceId);
  try {
    const existingDev = await getDoc(deviceRef);
    if (!existingDev.exists()) {
      await setDoc(deviceRef, {
        deviceId,
        ownerId: uid,
        label: devMeta.label,
        platform: devMeta.platform,
        keySynced: true,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(deviceRef, {
        label: devMeta.label,
        platform: devMeta.platform,
        keySynced: true,
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/devices/${deviceId}`);
  }
}

export async function updateOnlineStatus(uid: string, isOnline: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'userDirectory', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal presence update
  }
}

export async function updateProfileInfo(
  uid: string,
  displayName: string,
  about: string,
  avatarUrl?: string,
  discoverable?: boolean,
): Promise<void> {
  const cleanName = displayName.trim().slice(0, 80);
  const cleanAbout = about.trim().slice(0, 180);
  if (!cleanName) return;
  const payload: Record<string, unknown> = {
    displayName: cleanName,
    about: cleanAbout,
    updatedAt: serverTimestamp(),
  };
  if (typeof avatarUrl === 'string') {
    payload.avatarUrl = avatarUrl.slice(0, 150000);
  }
  if (typeof discoverable === 'boolean') {
    payload.discoverable = discoverable;
  }
  try {
    await updateDoc(doc(db, 'userDirectory', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `userDirectory/${uid}`);
  }
}

export async function loadUserPreferences(uid: string): Promise<UserPreferences> {
  const ref = doc(db, 'users', uid, 'private', 'preferences');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserPreferences;
      return {
        readReceipts: data.readReceipts ?? true,
        showOnlineStatus: data.showOnlineStatus ?? true,
        defaultDisappearingSeconds: data.defaultDisappearingSeconds ?? 0,
        customLists: data.customLists,
        quickReplies: Array.isArray(data.quickReplies) ? data.quickReplies : undefined,
        proShowBadge: data.proShowBadge ?? true,
        lastSeenVisibility: data.lastSeenVisibility ?? (data.showOnlineStatus === false ? 'nobody' : 'everyone'),
        profilePhotoVisibility: data.profilePhotoVisibility ?? 'everyone',
        aboutVisibility: data.aboutVisibility ?? 'everyone',
        groupsAddVisibility: data.groupsAddVisibility ?? 'everyone',
        statusPrivacy: data.statusPrivacy ?? 'contacts',
        silenceUnknownCallers: data.silenceUnknownCallers ?? false,
        protectIpInCalls: data.protectIpInCalls ?? false,
        securityNotifications: data.securityNotifications ?? true,
        keepArchived: data.keepArchived ?? true,
        updatedAt: data.updatedAt ?? null,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/private/preferences`);
  }
  return {
    readReceipts: true,
    showOnlineStatus: true,
    defaultDisappearingSeconds: 0,
    proShowBadge: true,
    lastSeenVisibility: 'everyone',
    profilePhotoVisibility: 'everyone',
    aboutVisibility: 'everyone',
    groupsAddVisibility: 'everyone',
    statusPrivacy: 'contacts',
    silenceUnknownCallers: false,
    protectIpInCalls: false,
    securityNotifications: true,
    keepArchived: true,
  };
}

export async function saveUserPreferences(
  uid: string,
  prefs: Omit<UserPreferences, 'updatedAt'>,
): Promise<void> {
  const ref = doc(db, 'users', uid, 'private', 'preferences');
  const cleanLists = Array.isArray(prefs.customLists)
    ? Array.from(
        new Set(
          prefs.customLists
            .map((l) => l.trim().slice(0, 32))
            .filter(Boolean),
        ),
      ).slice(0, 12)
    : undefined;
  const cleanQuickReplies = Array.isArray(prefs.quickReplies)
    ? prefs.quickReplies
        .map((q) => ({
          shortcut: String(q?.shortcut || '')
            .trim()
            .replace(/^\/+/, '')
            .replace(/\s+/g, '')
            .slice(0, 24),
          text: String(q?.text || '').trim().slice(0, 300),
        }))
        .filter((q) => q.shortcut && q.text)
        .slice(0, 20)
    : undefined;
  try {
    await setDoc(ref, {
      readReceipts: prefs.readReceipts,
      showOnlineStatus: prefs.showOnlineStatus,
      defaultDisappearingSeconds: prefs.defaultDisappearingSeconds,
      ...(cleanLists !== undefined ? { customLists: cleanLists } : {}),
      ...(cleanQuickReplies !== undefined ? { quickReplies: cleanQuickReplies } : {}),
      ...(typeof prefs.proShowBadge === 'boolean' ? { proShowBadge: prefs.proShowBadge } : {}),
      ...(prefs.lastSeenVisibility ? { lastSeenVisibility: prefs.lastSeenVisibility } : {}),
      ...(prefs.profilePhotoVisibility ? { profilePhotoVisibility: prefs.profilePhotoVisibility } : {}),
      ...(prefs.aboutVisibility ? { aboutVisibility: prefs.aboutVisibility } : {}),
      ...(prefs.groupsAddVisibility ? { groupsAddVisibility: prefs.groupsAddVisibility } : {}),
      ...(prefs.statusPrivacy ? { statusPrivacy: prefs.statusPrivacy } : {}),
      ...(typeof prefs.silenceUnknownCallers === 'boolean'
        ? { silenceUnknownCallers: prefs.silenceUnknownCallers }
        : {}),
      ...(typeof prefs.protectIpInCalls === 'boolean'
        ? { protectIpInCalls: prefs.protectIpInCalls }
        : {}),
      ...(typeof prefs.securityNotifications === 'boolean'
        ? { securityNotifications: prefs.securityNotifications }
        : {}),
      ...(typeof prefs.keepArchived === 'boolean' ? { keepArchived: prefs.keepArchived } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/preferences`);
  }
}

export async function revokeDeviceSession(uid: string, deviceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/devices/${deviceId}`);
  }
}

export async function fetchDiscoverableUsers(currentUid: string): Promise<DirectoryUser[]> {
  try {
    const q = query(
      collection(db, 'userDirectory'),
      where('discoverable', '==', true),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DirectoryUser)
      .filter((u) => u.uid !== currentUid);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'userDirectory');
  }
}

export async function ensureSelfNotesChat(
  user: User,
  myKeys: IdentityKeyBundle,
): Promise<string> {
  const chatId = `notes_${user.uid}`;
  const inboxRef = doc(db, 'users', user.uid, 'inbox', chatId);
  try {
    const existing = await getDoc(inboxRef);
    if (existing.exists()) return chatId;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}/inbox/${chatId}`);
  }

  const roomKey = await generateRoomKey();
  const wrapped = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, myKeys.publicKeyJwk);
  const welcomeEnc = await encryptMessagePayload(roomKey, {
    text: 'Your personal end-to-end encrypted vault. Synced across desktop and mobile devices.',
  });
  const previewEnc = await encryptTextString(roomKey, 'Encrypted notes ready');

  const batch = writeBatch(db);
  const chatRef = doc(db, 'chats', chatId);
  const memberRef = doc(db, 'chats', chatId, 'members', user.uid);
  const msgId = makeId('msg');
  const msgRef = doc(db, 'chats', chatId, 'messages', msgId);

  batch.set(chatRef, {
    chatId,
    type: 'direct',
    title: 'Saved Notes',
    description: 'End-to-end encrypted personal space across your linked devices.',
    avatarUrl: '',
    createdBy: user.uid,
    disappearingSeconds: 0,
    memberCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    uid: user.uid,
    chatId,
    role: 'admin',
    displayName: (user.displayName || 'Me').slice(0, 80),
    avatarUrl: (user.photoURL || '').slice(0, 500),
    publicKeyJwk: myKeys.publicKeyJwk,
    wrappedRoomKey: wrapped.wrappedRoomKey,
    wrapIv: wrapped.wrapIv,
    wrappedByUid: user.uid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(msgRef, {
    messageId: msgId,
    chatId,
    senderId: user.uid,
    senderName: (user.displayName || 'Me').slice(0, 80),
    kind: 'system',
    ciphertext: welcomeEnc.ciphertext,
    iv: welcomeEnc.iv,
    replyToId: '',
    replyPreviewCiphertext: '',
    replyPreviewIv: '',
    hasAttachment: false,
    chunkCount: 0,
    isDeleted: false,
    expiresAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(inboxRef, {
    chatId,
    ownerId: user.uid,
    peerUid: user.uid,
    type: 'direct',
    title: 'Saved Notes',
    avatarUrl: '',
    disappearingSeconds: 0,
    lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
    lastMessageIv: previewEnc.iv,
    lastSenderId: user.uid,
    unreadCount: 0,
    isPinned: true,
    isMuted: false,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }
  return chatId;
}

export async function createOrGetDirectChat(
  currentUser: DirectoryUser,
  peer: DirectoryUser,
  myKeys: IdentityKeyBundle,
): Promise<string> {
  const sortedIds = [currentUser.uid, peer.uid].sort();
  const chatId = `dm_${sortedIds[0].slice(0, 24)}_${sortedIds[1].slice(0, 24)}`;

  try {
    const existingInbox = await getDoc(doc(db, 'users', currentUser.uid, 'inbox', chatId));
    if (existingInbox.exists()) {
      return chatId;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${currentUser.uid}/inbox/${chatId}`);
  }

  const roomKey = await generateRoomKey();
  const wrapMe = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, myKeys.publicKeyJwk);
  const wrapPeer = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, peer.publicKeyJwk);
  const initEnc = await encryptMessagePayload(roomKey, {
    text: `Messages and calls are end-to-end encrypted with ${peer.displayName}.`,
  });
  const previewEnc = await encryptTextString(roomKey, 'Encrypted conversation started');

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', chatId), {
    chatId,
    type: 'direct',
    title: '',
    description: 'Direct encrypted conversation',
    avatarUrl: '',
    createdBy: currentUser.uid,
    disappearingSeconds: 0,
    memberCount: 2,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'chats', chatId, 'members', currentUser.uid), {
    uid: currentUser.uid,
    chatId,
    role: 'admin',
    displayName: currentUser.displayName.slice(0, 80),
    avatarUrl: currentUser.avatarUrl.slice(0, 500),
    publicKeyJwk: myKeys.publicKeyJwk,
    wrappedRoomKey: wrapMe.wrappedRoomKey,
    wrapIv: wrapMe.wrapIv,
    wrappedByUid: currentUser.uid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'chats', chatId, 'members', peer.uid), {
    uid: peer.uid,
    chatId,
    role: 'member',
    displayName: peer.displayName.slice(0, 80),
    avatarUrl: peer.avatarUrl.slice(0, 500),
    publicKeyJwk: peer.publicKeyJwk,
    wrappedRoomKey: wrapPeer.wrappedRoomKey,
    wrapIv: wrapPeer.wrapIv,
    wrappedByUid: currentUser.uid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const msgId = makeId('msg');
  batch.set(doc(db, 'chats', chatId, 'messages', msgId), {
    messageId: msgId,
    chatId,
    senderId: currentUser.uid,
    senderName: currentUser.displayName.slice(0, 80),
    kind: 'system',
    ciphertext: initEnc.ciphertext,
    iv: initEnc.iv,
    replyToId: '',
    replyPreviewCiphertext: '',
    replyPreviewIv: '',
    hasAttachment: false,
    chunkCount: 0,
    isDeleted: false,
    expiresAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', currentUser.uid, 'inbox', chatId), {
    chatId,
    ownerId: currentUser.uid,
    peerUid: peer.uid,
    type: 'direct',
    title: peer.displayName.slice(0, 100),
    avatarUrl: peer.avatarUrl.slice(0, 500),
    disappearingSeconds: 0,
    lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
    lastMessageIv: previewEnc.iv,
    lastSenderId: currentUser.uid,
    unreadCount: 0,
    isPinned: false,
    isMuted: false,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', peer.uid, 'inbox', chatId), {
    chatId,
    ownerId: peer.uid,
    peerUid: currentUser.uid,
    type: 'direct',
    title: currentUser.displayName.slice(0, 100),
    avatarUrl: currentUser.avatarUrl.slice(0, 500),
    disappearingSeconds: 0,
    lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
    lastMessageIv: previewEnc.iv,
    lastSenderId: currentUser.uid,
    unreadCount: 1,
    isPinned: false,
    isMuted: false,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }
  return chatId;
}

export async function createGroupChat(
  currentUser: DirectoryUser,
  title: string,
  description: string,
  peers: DirectoryUser[],
  disappearingSeconds: number,
  myKeys: IdentityKeyBundle,
): Promise<string> {
  const chatId = makeId('grp');
  const cleanTitle = title.trim().slice(0, 100) || 'Encrypted Group';
  const cleanDesc = description.trim().slice(0, 300);
  const groupAvatar = '/src/assets/images/group_abstract_avatar_1797137952027.jpg';

  const roomKey = await generateRoomKey();
  const allMembers = [currentUser, ...peers.filter((p) => p.uid !== currentUser.uid)].slice(0, 50);

  const initEnc = await encryptMessagePayload(roomKey, {
    text: `${currentUser.displayName} created group "${cleanTitle}". All messages are end-to-end encrypted.`,
  });
  const previewEnc = await encryptTextString(roomKey, `Group created by ${currentUser.displayName}`);

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', chatId), {
    chatId,
    type: 'group',
    title: cleanTitle,
    description: cleanDesc,
    avatarUrl: groupAvatar,
    createdBy: currentUser.uid,
    disappearingSeconds,
    memberCount: allMembers.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const member of allMembers) {
    const wrapped = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, member.publicKeyJwk);
    batch.set(doc(db, 'chats', chatId, 'members', member.uid), {
      uid: member.uid,
      chatId,
      role: member.uid === currentUser.uid ? 'admin' : 'member',
      displayName: member.displayName.slice(0, 80),
      avatarUrl: member.avatarUrl.slice(0, 500),
      publicKeyJwk: member.publicKeyJwk,
      wrappedRoomKey: wrapped.wrappedRoomKey,
      wrapIv: wrapped.wrapIv,
      wrappedByUid: currentUser.uid,
      wrappedByPubKeyJwk: myKeys.publicKeyJwk,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', member.uid, 'inbox', chatId), {
      chatId,
      ownerId: member.uid,
      peerUid: '',
      type: 'group',
      title: cleanTitle,
      avatarUrl: groupAvatar,
      disappearingSeconds,
      lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
      lastMessageIv: previewEnc.iv,
      lastSenderId: currentUser.uid,
      unreadCount: member.uid === currentUser.uid ? 0 : 1,
      isPinned: false,
      isMuted: false,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const msgId = makeId('msg');
  batch.set(doc(db, 'chats', chatId, 'messages', msgId), {
    messageId: msgId,
    chatId,
    senderId: currentUser.uid,
    senderName: currentUser.displayName.slice(0, 80),
    kind: 'system',
    ciphertext: initEnc.ciphertext,
    iv: initEnc.iv,
    replyToId: '',
    replyPreviewCiphertext: '',
    replyPreviewIv: '',
    hasAttachment: false,
    chunkCount: 0,
    isDeleted: false,
    expiresAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }
  return chatId;
}

export async function addMemberToGroup(
  chat: ChatMeta,
  newMember: DirectoryUser,
  roomKey: CryptoKey,
  myUid: string,
  myKeys: IdentityKeyBundle,
): Promise<void> {
  const wrapped = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, newMember.publicKeyJwk);
  const previewEnc = await encryptTextString(roomKey, `${newMember.displayName} joined the group`);
  const sysEnc = await encryptMessagePayload(roomKey, {
    text: `${newMember.displayName} was added to the group.`,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', chat.chatId, 'members', newMember.uid), {
    uid: newMember.uid,
    chatId: chat.chatId,
    role: 'member',
    displayName: newMember.displayName.slice(0, 80),
    avatarUrl: newMember.avatarUrl.slice(0, 500),
    publicKeyJwk: newMember.publicKeyJwk,
    wrappedRoomKey: wrapped.wrappedRoomKey,
    wrapIv: wrapped.wrapIv,
    wrappedByUid: myUid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', newMember.uid, 'inbox', chat.chatId), {
    chatId: chat.chatId,
    ownerId: newMember.uid,
    peerUid: '',
    type: 'group',
    title: chat.title.slice(0, 100) || 'Encrypted Group',
    avatarUrl: chat.avatarUrl.slice(0, 500),
    disappearingSeconds: chat.disappearingSeconds,
    lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
    lastMessageIv: previewEnc.iv,
    lastSenderId: myUid,
    unreadCount: 1,
    isPinned: false,
    isMuted: false,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'chats', chat.chatId), {
    memberCount: Math.min(50, chat.memberCount + 1),
    updatedAt: serverTimestamp(),
  });

  const msgId = makeId('msg');
  batch.set(doc(db, 'chats', chat.chatId, 'messages', msgId), {
    messageId: msgId,
    chatId: chat.chatId,
    senderId: myUid,
    senderName: 'System',
    kind: 'system',
    ciphertext: sysEnc.ciphertext,
    iv: sysEnc.iv,
    replyToId: '',
    replyPreviewCiphertext: '',
    replyPreviewIv: '',
    hasAttachment: false,
    chunkCount: 0,
    isDeleted: false,
    expiresAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chat.chatId}/members/${newMember.uid}`);
  }
}

export async function removeGroupMember(
  chat: ChatMeta,
  targetUid: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'chats', chat.chatId, 'members', targetUid));
    await updateDoc(doc(db, 'chats', chat.chatId), {
      memberCount: Math.max(1, chat.memberCount - 1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chats/${chat.chatId}/members/${targetUid}`);
  }
}

export async function updateGroupDetails(
  chatId: string,
  title: string,
  description: string,
  memberUids: string[],
  avatarUrl?: string,
): Promise<void> {
  const cleanTitle = title.trim().slice(0, 100);
  const cleanDesc = description.trim().slice(0, 300);
  if (!cleanTitle) return;

  const chatPatch: Record<string, unknown> = {
    title: cleanTitle,
    description: cleanDesc,
    updatedAt: serverTimestamp(),
  };
  const inboxPatch: Record<string, unknown> = {
    title: cleanTitle,
    updatedAt: serverTimestamp(),
  };
  if (typeof avatarUrl === 'string') {
    const safeAvatar = avatarUrl.slice(0, 150000);
    chatPatch.avatarUrl = safeAvatar;
    inboxPatch.avatarUrl = safeAvatar;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId), chatPatch);
  for (const mUid of memberUids) {
    batch.update(doc(db, 'users', mUid, 'inbox', chatId), inboxPatch);
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function updateGroupMemberRole(
  chatId: string,
  targetUid: string,
  role: 'admin' | 'member',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId, 'members', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/members/${targetUid}`);
  }
}

export async function leaveGroupChat(
  chat: ChatMeta,
  uid: string,
  displayName: string,
  roomKey: CryptoKey | null,
  memberUids: string[],
): Promise<void> {
  if (roomKey) {
    try {
      const sysEnc = await encryptMessagePayload(roomKey, {
        text: `${displayName} left the group.`,
      });
      const msgId = makeId('msg');
      await setDoc(doc(db, 'chats', chat.chatId, 'messages', msgId), {
        messageId: msgId,
        chatId: chat.chatId,
        senderId: uid,
        senderName: displayName.slice(0, 80),
        kind: 'system',
        ciphertext: sysEnc.ciphertext,
        iv: sysEnc.iv,
        replyToId: '',
        replyPreviewCiphertext: '',
        replyPreviewIv: '',
        hasAttachment: false,
        chunkCount: 0,
        isDeleted: false,
        expiresAtMs: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if announcing leave fails
    }
  }

  const batch = writeBatch(db);
  if (chat.memberCount > 1 && memberUids.length > 1) {
    batch.update(doc(db, 'chats', chat.chatId), {
      memberCount: Math.max(1, chat.memberCount - 1),
      updatedAt: serverTimestamp(),
    });
  }
  batch.delete(doc(db, 'chats', chat.chatId, 'members', uid));
  batch.delete(doc(db, 'users', uid, 'inbox', chat.chatId));

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chats/${chat.chatId}/members/${uid}`);
  }
}

export async function unwrapChatRoomKey(
  memberDoc: ChatMember,
  myKeys: IdentityKeyBundle,
): Promise<CryptoKey> {
  return await unwrapRoomKey(
    memberDoc.wrappedRoomKey,
    memberDoc.wrapIv,
    myKeys.privateKey,
    memberDoc.wrappedByPubKeyJwk,
  );
}

export async function sendEncryptedMessage(params: {
  chatId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  payload: MessagePlaintextPayload;
  roomKey: CryptoKey;
  memberUids: string[];
  disappearingSeconds: number;
  replyTo?: DecryptedMessage | null;
  viewOnce?: boolean;
  messageId?: string;
  maxChunks?: number;
}): Promise<void> {
  const {
    chatId,
    senderId,
    senderName,
    kind,
    payload,
    roomKey,
    memberUids,
    disappearingSeconds,
    replyTo,
    viewOnce = false,
    messageId: providedMessageId,
    maxChunks = 10,
  } = params;

  const messageId = providedMessageId || makeId('msg');
  const dataUrl = payload.dataUrl || '';
  const CHUNK_CHAR_LIMIT = 340000;
  let chunkCount = 0;

  // Split large file attachments into encrypted chunks if needed
  const payloadForMain: MessagePlaintextPayload = {
    ...payload,
    ...(viewOnce ? { viewOnce: true } : {}),
  };

  let chunkSlices: string[] = [];
  const allowedMaxChunks = Math.min(20, Math.max(1, Math.round(maxChunks)));
  if (dataUrl.length > CHUNK_CHAR_LIMIT) {
    payloadForMain.dataUrl = '';
    const totalChunks = Math.ceil(dataUrl.length / CHUNK_CHAR_LIMIT);
    if (totalChunks > allowedMaxChunks) {
      throw new Error(`File exceeds your current ${Math.round(allowedMaxChunks * 0.25 * 10) / 10} MB encrypted chunk quota.`);
    }
    chunkCount = totalChunks;
    chunkSlices = Array.from({ length: totalChunks }, (_, i) =>
      dataUrl.slice(i * CHUNK_CHAR_LIMIT, (i + 1) * CHUNK_CHAR_LIMIT),
    );
  }

  let replyPreviewCiphertext = '';
  let replyPreviewIv = '';
  if (replyTo) {
    const summary =
      replyTo.viewOnce
        ? 'View-once media'
        : replyTo.kind === 'location'
          ? `Location: ${replyTo.payload.locationLabel || 'Pinned spot'}`
          : replyTo.kind === 'contact'
            ? `Contact: ${replyTo.payload.contactName || 'Contact'}`
            : replyTo.kind === 'event'
              ? `Event: ${replyTo.payload.eventTitle || 'Event'}`
              : replyTo.kind === 'payment'
                ? `Payment: ${replyTo.payload.paymentTitle || 'Request'}`
                : replyTo.kind === 'sticker'
                ? `Sticker: ${replyTo.payload.stickerLabel || 'Sticker'}`
                : replyTo.kind === 'audio'
                  ? 'Voice message'
                  : replyTo.kind === 'image'
                    ? replyTo.payload.text || 'Photo'
                    : replyTo.payload.text ||
                      (replyTo.payload.fileName ? `Attachment: ${replyTo.payload.fileName}` : 'Message');
    const cleanSummary = summary.slice(0, 140);
    payloadForMain.replySenderName = replyTo.senderName.slice(0, 80);
    payloadForMain.replySenderId = replyTo.senderId;
    payloadForMain.replyKind = replyTo.kind;
    payloadForMain.replySnippet = cleanSummary;
    const encReply = await encryptTextString(
      roomKey,
      `${replyTo.senderName}: ${cleanSummary.slice(0, 120)}`,
    );
    replyPreviewCiphertext = encReply.ciphertext.slice(0, 2048);
    replyPreviewIv = encReply.iv;
  }

  const chunkAndMainPromise = Promise.all([
    Promise.all(
      chunkSlices.map(async (slice, index) => {
        const encChunk = await encryptTextString(roomKey, slice);
        return { index, ciphertext: encChunk.ciphertext, iv: encChunk.iv };
      }),
    ),
    encryptMessagePayload(roomKey, payloadForMain),
  ]);

  const previewLabel = viewOnce
    ? kind === 'image'
      ? 'View-once photo'
      : 'View-once media'
    : kind === 'image'
      ? 'Photo'
      : kind === 'audio'
        ? 'Voice message'
        : kind === 'sticker'
          ? `Sticker${payload.stickerLabel ? `: ${payload.stickerLabel.slice(0, 40)}` : ''}`
          : kind === 'file'
            ? payload.fileName || 'File'
            : kind === 'location'
              ? payload.locationLabel
                ? `Location: ${payload.locationLabel.slice(0, 60)}`
                : 'Shared location'
              : kind === 'contact'
                ? `Contact: ${(payload.contactName || 'Contact').slice(0, 60)}`
                : kind === 'event'
                  ? `Event: ${(payload.eventTitle || 'Upcoming Event').slice(0, 60)}`
                  : kind === 'payment'
                    ? `Payment: ${(payload.paymentTitle || 'Payment Request').slice(0, 56)}`
                    : kind === 'poll'
                      ? `Poll: ${(payload.pollQuestion || payload.text).slice(0, 72)}`
                      : payload.text.slice(0, 90);
  const [chunksToWrite, mainEnc] = await chunkAndMainPromise;
  const previewEnc = await encryptTextString(roomKey, previewLabel || 'Encrypted message');

  const expiresAtMs =
    disappearingSeconds > 0 ? Date.now() + disappearingSeconds * 1000 : 0;

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', chatId, 'messages', messageId), {
    messageId,
    chatId,
    senderId,
    senderName: senderName.slice(0, 80),
    kind,
    ciphertext: mainEnc.ciphertext,
    iv: mainEnc.iv,
    replyToId: replyTo ? replyTo.messageId : '',
    replyPreviewCiphertext,
    replyPreviewIv,
    hasAttachment: kind === 'image' || kind === 'file' || kind === 'audio',
    chunkCount,
    isDeleted: false,
    viewOnce: Boolean(viewOnce),
    viewOnceOpenedBy: [],
    expiresAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const ch of chunksToWrite) {
    batch.set(doc(db, 'chats', chatId, 'messages', messageId, 'chunks', String(ch.index)), {
      chunkIndex: ch.index,
      messageId,
      chatId,
      senderId,
      ciphertext: ch.ciphertext,
      iv: ch.iv,
      createdAt: serverTimestamp(),
    });
  }

  for (const mUid of memberUids) {
    batch.update(doc(db, 'users', mUid, 'inbox', chatId), {
      lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
      lastMessageIv: previewEnc.iv,
      lastSenderId: senderId,
      lastMessageAt: serverTimestamp(),
      unreadCount: mUid === senderId ? 0 : increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function loadChunkedAttachmentDataUrl(
  chatId: string,
  messageId: string,
  roomKey: CryptoKey,
): Promise<string> {
  const path = `chats/${chatId}/messages/${messageId}/chunks`;
  try {
    const q = query(collection(db, path), orderBy('chunkIndex', 'asc'), limit(20));
    const snap = await getDocs(q);
    const parts = await Promise.all(
      snap.docs.map((d) => {
        const data = d.data() as { ciphertext: string; iv: string };
        return decryptMessagePayloadSafeText(roomKey, data.ciphertext, data.iv);
      }),
    );
    return parts.join('');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function decryptMessagePayloadSafeText(
  roomKey: CryptoKey,
  ciphertext: string,
  iv: string,
): Promise<string> {
  const { decryptTextString } = await import('./crypto');
  return await decryptTextString(roomKey, ciphertext, iv);
}

export async function decryptMessageDoc(
  docData: EncryptedMessageDoc,
  roomKey: CryptoKey,
): Promise<DecryptedMessage> {
  try {
    const payload = docData.isDeleted
      ? { text: 'This message was deleted' }
      : await decryptMessagePayload(roomKey, docData.ciphertext, docData.iv);
    let replyPreviewText = '';
    if (docData.replyPreviewCiphertext && docData.replyPreviewIv) {
      try {
        replyPreviewText = await decryptMessagePayloadSafeText(
          roomKey,
          docData.replyPreviewCiphertext,
          docData.replyPreviewIv,
        );
      } catch {
        replyPreviewText = 'Encrypted message';
      }
    }
    return {
      messageId: docData.messageId,
      chatId: docData.chatId,
      senderId: docData.senderId,
      senderName: docData.senderName,
      kind: docData.kind,
      payload,
      replyToId: docData.replyToId,
      replyPreviewText,
      hasAttachment: docData.hasAttachment,
      chunkCount: docData.chunkCount,
      isDeleted: docData.isDeleted,
      viewOnce: Boolean(docData.viewOnce || payload.viewOnce),
      viewOnceOpenedBy: Array.isArray(docData.viewOnceOpenedBy) ? docData.viewOnceOpenedBy : [],
      expiresAtMs: docData.expiresAtMs,
      createdAtMs: docData.createdAt ? docData.createdAt.toMillis() : Date.now(),
    };
  } catch {
    return {
      messageId: docData.messageId,
      chatId: docData.chatId,
      senderId: docData.senderId,
      senderName: docData.senderName,
      kind: docData.kind,
      payload: { text: 'Unable to decrypt message on this key' },
      replyToId: docData.replyToId,
      hasAttachment: docData.hasAttachment,
      chunkCount: docData.chunkCount,
      isDeleted: docData.isDeleted,
      viewOnce: Boolean(docData.viewOnce),
      viewOnceOpenedBy: Array.isArray(docData.viewOnceOpenedBy) ? docData.viewOnceOpenedBy : [],
      expiresAtMs: docData.expiresAtMs,
      createdAtMs: docData.createdAt ? docData.createdAt.toMillis() : Date.now(),
      decryptionError: true,
    };
  }
}

export async function markViewOnceMessageOpened(
  chatId: string,
  messageId: string,
  viewerUid: string,
  existingOpenedBy: string[] = [],
): Promise<void> {
  if (existingOpenedBy.includes(viewerUid)) return;
  const nextList = Array.from(new Set([...existingOpenedBy, viewerUid])).slice(0, 50);
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      viewOnceOpenedBy: nextList,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function clearChatHistoryForUser(uid: string, chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      clearedAtMs: Date.now(),
      unreadCount: 0,
      lastMessageCiphertext: '',
      lastMessageIv: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function fetchChatMessagesForSearch(
  chatId: string,
  roomKey: CryptoKey,
  clearedAtMs = 0,
): Promise<DecryptedMessage[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'chats', chatId, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(40),
      ),
    );
    const docs = snap.docs.map((d) => d.data() as EncryptedMessageDoc);
    const decrypted = await Promise.all(docs.map((m) => decryptMessageDoc(m, roomKey)));
    const now = Date.now();
    return decrypted.filter(
      (m) =>
        !m.isDeleted &&
        !m.decryptionError &&
        !m.viewOnce &&
        m.createdAtMs > clearedAtMs &&
        !(m.expiresAtMs > 0 && m.expiresAtMs <= now),
    );
  } catch {
    return [];
  }
}

export async function editEncryptedMessage(params: {
  chatId: string;
  messageId: string;
  payload: MessagePlaintextPayload;
  roomKey: CryptoKey;
  memberUids: string[];
  isLatestMessage: boolean;
}): Promise<void> {
  const { chatId, messageId, payload, roomKey, memberUids, isLatestMessage } = params;
  const nextPayload: MessagePlaintextPayload = {
    ...payload,
    editedAtMs: Date.now(),
  };
  const mainEnc = await encryptMessagePayload(roomKey, nextPayload);
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId, 'messages', messageId), {
    ciphertext: mainEnc.ciphertext,
    iv: mainEnc.iv,
    updatedAt: serverTimestamp(),
  });

  if (isLatestMessage) {
    const previewEnc = await encryptTextString(
      roomKey,
      nextPayload.text.slice(0, 90) || 'Edited message',
    );
    for (const mUid of memberUids) {
      batch.update(doc(db, 'users', mUid, 'inbox', chatId), {
        lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
        lastMessageIv: previewEnc.iv,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function softDeleteMessage(
  chatId: string,
  messageId: string,
  roomKey: CryptoKey,
): Promise<void> {
  const deletedEnc = await encryptMessagePayload(roomKey, { text: 'This message was deleted' });
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      ciphertext: deletedEnc.ciphertext,
      iv: deletedEnc.iv,
      isDeleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function purgeExpiredMessages(
  chatId: string,
  expiredMessages: DecryptedMessage[],
): Promise<void> {
  if (expiredMessages.length === 0) return;
  for (const msg of expiredMessages.slice(0, 10)) {
    try {
      if (msg.chunkCount > 0) {
        const chunksSnap = await getDocs(
          query(collection(db, 'chats', chatId, 'messages', msg.messageId, 'chunks'), limit(20)),
        );
        for (const ch of chunksSnap.docs) {
          await deleteDoc(ch.ref);
        }
      }
      await deleteDoc(doc(db, 'chats', chatId, 'messages', msg.messageId));
    } catch {
      // Ignore race if another participant already purged it
    }
  }
}

export async function toggleMessageReaction(
  chatId: string,
  messageId: string,
  userId: string,
  userName: string,
  emoji: string,
  existingReaction?: MessageReaction,
): Promise<void> {
  const reactionId = `${messageId}_${userId}`;
  const ref = doc(db, 'chats', chatId, 'reactions', reactionId);
  try {
    if (existingReaction && existingReaction.emoji === emoji) {
      await deleteDoc(ref);
    } else if (existingReaction) {
      await updateDoc(ref, {
        emoji: emoji.slice(0, 16),
        userName: userName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        reactionId,
        chatId,
        messageId,
        userId,
        userName: userName.slice(0, 80),
        emoji: emoji.slice(0, 16),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}/reactions/${reactionId}`);
  }
}

export async function setTypingState(
  chatId: string,
  userId: string,
  displayName: string,
  isTyping: boolean,
): Promise<void> {
  const ref = doc(db, 'chats', chatId, 'typing', userId);
  try {
    await setDoc(ref, {
      uid: userId,
      chatId,
      displayName: displayName.slice(0, 80),
      isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Typing indicator is ephemeral
  }
}

export async function updateChatDisappearingTimer(
  chatId: string,
  seconds: number,
  memberUids: string[],
  roomKey: CryptoKey,
  senderId: string,
  senderName: string,
): Promise<void> {
  const label =
    seconds === 0
      ? 'Disappearing messages turned off'
      : seconds < 60
        ? `Disappearing messages set to ${seconds}s`
        : seconds < 3600
          ? `Disappearing messages set to ${Math.round(seconds / 60)}m`
          : seconds < 86400
            ? `Disappearing messages set to ${Math.round(seconds / 3600)}h`
            : `Disappearing messages set to ${Math.round(seconds / 86400)}d`;

  const sysEnc = await encryptMessagePayload(roomKey, { text: `${senderName}: ${label}.` });
  const batch = writeBatch(db);

  batch.update(doc(db, 'chats', chatId), {
    disappearingSeconds: seconds,
    updatedAt: serverTimestamp(),
  });

  for (const mUid of memberUids) {
    batch.update(doc(db, 'users', mUid, 'inbox', chatId), {
      disappearingSeconds: seconds,
      updatedAt: serverTimestamp(),
    });
  }

  const msgId = makeId('msg');
  batch.set(doc(db, 'chats', chatId, 'messages', msgId), {
    messageId: msgId,
    chatId,
    senderId,
    senderName: senderName.slice(0, 80),
    kind: 'system',
    ciphertext: sysEnc.ciphertext,
    iv: sysEnc.iv,
    replyToId: '',
    replyPreviewCiphertext: '',
    replyPreviewIv: '',
    hasAttachment: false,
    chunkCount: 0,
    isDeleted: false,
    expiresAtMs: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function markInboxRead(uid: string, chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      unreadCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export async function markChatReadReceipt(
  chatId: string,
  uid: string,
  readAtMs = Date.now(),
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId, 'members', uid), {
      lastReadAtMs: Math.min(9999999999999, Math.max(0, Math.round(readAtMs))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export async function markInboxUnread(uid: string, chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      unreadCount: 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function togglePinInbox(
  uid: string,
  chatId: string,
  isPinned: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      isPinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function compressImageIfNeeded(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  if (dataUrl.length <= 320000) return dataUrl;

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function compressAvatarToDataUrl(file: File): Promise<string> {
  const raw = await readFileAsDataUrl(file);
  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 224;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw.slice(0, 145000));
        return;
      }
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(raw.slice(0, 145000));
    img.src = raw;
  });
}

export async function toggleMuteInbox(
  uid: string,
  chatId: string,
  isMuted: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      isMuted,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function toggleArchiveInbox(
  uid: string,
  chatId: string,
  isArchived: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      isArchived,
      ...(isArchived ? { isPinned: false } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function deleteChatFromInbox(uid: string, chatId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'inbox', chatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function castPollVote(params: {
  chatId: string;
  pollId: string;
  userId: string;
  userName: string;
  optionIndex: number;
  allowMultiple: boolean;
  existingVote?: PollVote;
}): Promise<void> {
  const { chatId, pollId, userId, userName, optionIndex, allowMultiple, existingVote } = params;
  const voteId = `${pollId}_${userId}`;
  const ref = doc(db, 'chats', chatId, 'pollVotes', voteId);

  const prev = existingVote?.optionIndices || [];
  let next: number[];
  if (allowMultiple) {
    next = prev.includes(optionIndex)
      ? prev.filter((idx) => idx !== optionIndex)
      : [...prev, optionIndex].slice(0, 10);
  } else {
    next = prev.includes(optionIndex) ? [] : [optionIndex];
  }

  try {
    if (next.length === 0) {
      if (existingVote) {
        await deleteDoc(ref);
      }
      return;
    }
    if (existingVote) {
      await updateDoc(ref, {
        optionIndices: next,
        userName: userName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        voteId,
        chatId,
        pollId,
        userId,
        userName: userName.slice(0, 80),
        optionIndices: next,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}/pollVotes/${voteId}`);
  }
}

export async function toggleStarMessage(
  uid: string,
  msg: DecryptedMessage,
  chatTitle: string,
  currentlyStarred: boolean,
): Promise<void> {
  const ref = doc(db, 'users', uid, 'starred', msg.messageId);
  try {
    if (currentlyStarred) {
      await deleteDoc(ref);
    } else {
      const previewText = (
        msg.payload.text ||
        msg.payload.fileName ||
        (msg.kind === 'audio' ? 'Voice message' : 'Photo')
      ).slice(0, 500);
      await setDoc(ref, {
        messageId: msg.messageId,
        ownerId: uid,
        chatId: msg.chatId,
        chatTitle: chatTitle.slice(0, 100) || 'Chat',
        senderName: msg.senderName.slice(0, 80),
        previewText,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/starred/${msg.messageId}`);
  }
}

export async function fetchStarredMessages(uid: string): Promise<StarredMessage[]> {
  try {
    const q = query(
      collection(db, 'users', uid, 'starred'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StarredMessage);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/starred`);
  }
}

export async function unstarMessageById(uid: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'starred', messageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/starred/${messageId}`);
  }
}

export async function postStatusUpdate(params: {
  user: DirectoryUser;
  kind: 'text' | 'image' | 'audio';
  text: string;
  mediaDataUrl?: string;
  bgColor?: string;
}): Promise<string> {
  const statusId = makeId('st');
  const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000;
  try {
    await setDoc(doc(db, 'statuses', statusId), {
      statusId,
      uid: params.user.uid,
      authorName: params.user.displayName.slice(0, 80),
      authorAvatar: params.user.avatarUrl.slice(0, 150000),
      kind: params.kind,
      text: params.text.trim().slice(0, 500),
      mediaDataUrl: (params.mediaDataUrl || '').slice(0, 600000),
      bgColor: (params.bgColor || '#0F3D2E').slice(0, 40),
      expiresAtMs,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `statuses/${statusId}`);
  }
  return statusId;
}

export async function deleteStatusUpdate(statusId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'statuses', statusId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `statuses/${statusId}`);
  }
}

export async function markStatusViewed(
  statusId: string,
  viewer: DirectoryUser,
): Promise<void> {
  const viewRef = doc(db, 'statuses', statusId, 'views', viewer.uid);
  try {
    const snap = await getDoc(viewRef);
    if (snap.exists()) return;
    await setDoc(viewRef, {
      viewerUid: viewer.uid,
      statusId,
      viewerName: viewer.displayName.slice(0, 80),
      viewerAvatar: viewer.avatarUrl.slice(0, 150000),
      viewedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if status expired or already viewed
  }
}

export async function fetchStatusViewers(statusId: string): Promise<StatusView[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'statuses', statusId, 'views'), limit(50)),
    );
    return snap.docs.map((d) => d.data() as StatusView);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `statuses/${statusId}/views`);
  }
}

export async function pinChatMessage(params: {
  chatId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  roomKey: CryptoKey | null;
  action: 'pin' | 'unpin';
}): Promise<void> {
  const { chatId, messageId, senderId, senderName, roomKey, action } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId), {
    pinnedMessageId: action === 'pin' ? messageId.slice(0, 128) : '',
    updatedAt: serverTimestamp(),
  });

  if (roomKey) {
    const sysEnc = await encryptMessagePayload(roomKey, {
      text:
        action === 'pin'
          ? `${senderName} pinned a message.`
          : `${senderName} unpinned a message.`,
    });
    const sysId = makeId('msg');
    batch.set(doc(db, 'chats', chatId, 'messages', sysId), {
      messageId: sysId,
      chatId,
      senderId,
      senderName: senderName.slice(0, 80),
      kind: 'system',
      ciphertext: sysEnc.ciphertext,
      iv: sysEnc.iv,
      replyToId: '',
      replyPreviewCiphertext: '',
      replyPreviewIv: '',
      hasAttachment: false,
      chunkCount: 0,
      isDeleted: false,
      expiresAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function toggleGroupAnnouncementsMode(params: {
  chatId: string;
  announcementsOnly: boolean;
  senderId: string;
  senderName: string;
  roomKey: CryptoKey | null;
}): Promise<void> {
  const { chatId, announcementsOnly, senderId, senderName, roomKey } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId), {
    announcementsOnly,
    updatedAt: serverTimestamp(),
  });

  if (roomKey) {
    const sysEnc = await encryptMessagePayload(roomKey, {
      text: announcementsOnly
        ? `${senderName} changed group settings so only admins can send messages.`
        : `${senderName} allowed all participants to send messages.`,
    });
    const sysId = makeId('msg');
    batch.set(doc(db, 'chats', chatId, 'messages', sysId), {
      messageId: sysId,
      chatId,
      senderId,
      senderName: senderName.slice(0, 80),
      kind: 'system',
      ciphertext: sysEnc.ciphertext,
      iv: sysEnc.iv,
      replyToId: '',
      replyPreviewCiphertext: '',
      replyPreviewIv: '',
      hasAttachment: false,
      chunkCount: 0,
      isDeleted: false,
      expiresAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function blockUser(
  ownerUid: string,
  target: {
    uid: string;
    displayName: string;
    handle?: string;
    avatarUrl?: string;
  },
): Promise<void> {
  if (!target.uid || target.uid === ownerUid) return;
  const ref = doc(db, 'users', ownerUid, 'blocked', target.uid);
  const payload: Omit<BlockedUser, 'createdAt'> & { createdAt: ReturnType<typeof serverTimestamp> } = {
    blockedUid: target.uid,
    ownerId: ownerUid,
    displayName: (target.displayName || 'Contact').trim().slice(0, 80) || 'Contact',
    handle: (target.handle || '').trim().slice(0, 40),
    avatarUrl: (target.avatarUrl || '').slice(0, 150000),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${ownerUid}/blocked/${target.uid}`);
  }
}

export async function unblockUser(ownerUid: string, blockedUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'blocked', blockedUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerUid}/blocked/${blockedUid}`);
  }
}

export async function createCallLog(params: {
  ownerId: string;
  callId: string;
  chatId: string;
  peerName: string;
  peerAvatar: string;
  callType: CallLog['callType'];
  direction: CallLog['direction'];
  status: CallLog['status'];
  durationSec?: number;
}): Promise<string> {
  const logId = params.callId;
  const ref = doc(db, 'users', params.ownerId, 'callLogs', logId);
  try {
    await setDoc(ref, {
      logId,
      ownerId: params.ownerId,
      callId: params.callId,
      chatId: params.chatId,
      peerName: (params.peerName || 'Encrypted Call').trim().slice(0, 100) || 'Encrypted Call',
      peerAvatar: (params.peerAvatar || '').slice(0, 150000),
      callType: params.callType,
      direction: params.direction,
      status: params.status,
      durationSec: Math.min(86400, Math.max(0, Math.round(params.durationSec || 0))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal call telemetry log
  }
  return logId;
}

export async function updateCallLogResult(
  ownerId: string,
  logId: string,
  status: CallLog['status'],
  durationSec: number,
): Promise<void> {
  const ref = doc(db, 'users', ownerId, 'callLogs', logId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status,
      durationSec: Math.min(86400, Math.max(0, Math.round(durationSec))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal call log update
  }
}

export async function deleteCallLog(ownerId: string, logId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerId, 'callLogs', logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerId}/callLogs/${logId}`);
  }
}

export async function deleteReceivedCallSignal(ownerId: string, callId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerId, 'callSignals', callId));
  } catch {
    // Non-fatal
  }
}

export async function clearAllCallHistory(
  ownerId: string,
  logIds: string[],
  signalIds: string[],
): Promise<void> {
  const batch = writeBatch(db);
  for (const id of logIds.slice(0, 100)) {
    batch.delete(doc(db, 'users', ownerId, 'callLogs', id));
  }
  for (const id of signalIds.slice(0, 100)) {
    batch.delete(doc(db, 'users', ownerId, 'callSignals', id));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerId}/callLogs`);
  }
}

export async function toggleLockInbox(
  uid: string,
  chatId: string,
  isLocked: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      isLocked,
      ...(isLocked ? { isPinned: false, isArchived: false } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

const INVITE_URL_CACHE_PREFIX = 'cl_group_invite_url_';

export function buildGroupInviteUrl(inviteCode: string, privateKeyD: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/?joinInvite=${encodeURIComponent(inviteCode)}#k=${encodeURIComponent(privateKeyD)}`;
}

export function getCachedGroupInviteUrl(chatId: string): { inviteCode: string; url: string } | null {
  try {
    const raw = localStorage.getItem(`${INVITE_URL_CACHE_PREFIX}${chatId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { inviteCode?: string; url?: string };
    if (parsed?.inviteCode && parsed?.url) {
      return { inviteCode: parsed.inviteCode, url: parsed.url };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function parseGroupInviteInput(
  rawInput: string,
): { inviteCode: string; privateKeyD: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    const url = trimmed.startsWith('http')
      ? new URL(trimmed)
      : new URL(trimmed.startsWith('?') || trimmed.startsWith('/') ? `https://cipherline.local${trimmed.startsWith('/') ? '' : '/'}${trimmed}` : `https://cipherline.local/?${trimmed}`);
    const inviteCode = url.searchParams.get('joinInvite') || '';
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const privateKeyD = hashParams.get('k') || url.searchParams.get('k') || '';
    if (inviteCode && /^[a-zA-Z0-9_-]{1,128}$/.test(inviteCode) && privateKeyD) {
      return { inviteCode, privateKeyD };
    }
  } catch {
    // ignore parse failure
  }
  return null;
}

export async function createOrResetGroupInviteLink(params: {
  chat: ChatMeta;
  roomKey: CryptoKey;
  adminUid: string;
  adminName: string;
  myKeys: IdentityKeyBundle;
  previousInviteCode?: string;
}): Promise<{ inviteCode: string; url: string }> {
  const { chat, roomKey, adminUid, adminName, myKeys, previousInviteCode } = params;
  const inviteCode = makeId('inv');
  const ephemeralKeys = await generateIdentityKeyPair();
  const privateKeyD = String(ephemeralKeys.privateKeyJwk.d || '');
  if (!privateKeyD) {
    throw new Error('Could not generate group invite key.');
  }

  const wrapped = await wrapRoomKeyForMember(
    roomKey,
    myKeys.privateKey,
    ephemeralKeys.publicKeyJwk,
  );

  const batch = writeBatch(db);
  batch.set(doc(db, 'groupInvites', inviteCode), {
    inviteCode,
    chatId: chat.chatId,
    title: (chat.title || 'Encrypted Group').slice(0, 100),
    description: (chat.description || '').slice(0, 300),
    avatarUrl: (chat.avatarUrl || '').slice(0, 150000),
    memberCount: Math.max(1, Math.min(50, chat.memberCount || 1)),
    createdBy: adminUid,
    createdByName: (adminName || 'Admin').slice(0, 80),
    invitePubKeyJwk: ephemeralKeys.publicKeyJwk,
    wrappedRoomKey: wrapped.wrappedRoomKey,
    wrapIv: wrapped.wrapIv,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    revoked: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'chats', chat.chatId), {
    activeInviteCode: inviteCode,
    updatedAt: serverTimestamp(),
  });

  if (previousInviteCode && previousInviteCode !== inviteCode) {
    batch.update(doc(db, 'groupInvites', previousInviteCode), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `groupInvites/${inviteCode}`);
  }

  const url = buildGroupInviteUrl(inviteCode, privateKeyD);
  try {
    localStorage.setItem(
      `${INVITE_URL_CACHE_PREFIX}${chat.chatId}`,
      JSON.stringify({ inviteCode, url }),
    );
  } catch {
    // ignore storage errors
  }
  return { inviteCode, url };
}

export async function revokeGroupInviteLink(chatId: string, inviteCode: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'chats', chatId), {
    activeInviteCode: '',
    updatedAt: serverTimestamp(),
  });
  if (inviteCode) {
    batch.update(doc(db, 'groupInvites', inviteCode), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groupInvites/${inviteCode}`);
  }
  try {
    localStorage.removeItem(`${INVITE_URL_CACHE_PREFIX}${chatId}`);
  } catch {
    // ignore
  }
}

export async function fetchGroupInvitePreview(inviteCode: string): Promise<GroupInvite | null> {
  try {
    const snap = await getDoc(doc(db, 'groupInvites', inviteCode));
    if (!snap.exists()) return null;
    return snap.data() as GroupInvite;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `groupInvites/${inviteCode}`);
  }
}

export async function joinGroupViaInviteLink(params: {
  inviteCode: string;
  privateKeyD: string;
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
}): Promise<string> {
  const { inviteCode, privateKeyD, currentUser, myKeys } = params;
  const inviteSnap = await getDoc(doc(db, 'groupInvites', inviteCode));
  if (!inviteSnap.exists()) {
    throw new Error('This group invite link is invalid or expired.');
  }
  const invite = inviteSnap.data() as GroupInvite;
  if (invite.revoked) {
    throw new Error('This group invite link has been revoked by an admin.');
  }

  // Check if user is already in their inbox for this group
  const existingInbox = await getDoc(doc(db, 'users', currentUser.uid, 'inbox', invite.chatId));
  if (existingInbox.exists()) {
    return invite.chatId;
  }

  let roomKey: CryptoKey;
  try {
    const ephemeralBundle = await importIdentityFromJwks(invite.invitePubKeyJwk, {
      ...invite.invitePubKeyJwk,
      d: privateKeyD,
    });
    roomKey = await unwrapRoomKey(
      invite.wrappedRoomKey,
      invite.wrapIv,
      ephemeralBundle.privateKey,
      invite.wrappedByPubKeyJwk,
    );
  } catch {
    throw new Error('Missing or invalid encryption key in this invite link.');
  }

  const wrappedForMe = await wrapRoomKeyForMember(
    roomKey,
    myKeys.privateKey,
    myKeys.publicKeyJwk,
  );
  const previewEnc = await encryptTextString(
    roomKey,
    `${currentUser.displayName} joined via invite link`,
  );

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', invite.chatId, 'members', currentUser.uid), {
    uid: currentUser.uid,
    chatId: invite.chatId,
    role: 'member',
    displayName: currentUser.displayName.slice(0, 80),
    avatarUrl: currentUser.avatarUrl.slice(0, 500),
    publicKeyJwk: myKeys.publicKeyJwk,
    wrappedRoomKey: wrappedForMe.wrappedRoomKey,
    wrapIv: wrappedForMe.wrapIv,
    wrappedByUid: currentUser.uid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedViaInviteCode: inviteCode,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'chats', invite.chatId), {
    memberCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', currentUser.uid, 'inbox', invite.chatId), {
    chatId: invite.chatId,
    ownerId: currentUser.uid,
    peerUid: '',
    type: 'group',
    title: invite.title.slice(0, 100) || 'Encrypted Group',
    avatarUrl: invite.avatarUrl.slice(0, 500),
    disappearingSeconds: 0,
    lastMessageCiphertext: previewEnc.ciphertext.slice(0, 2048),
    lastMessageIv: previewEnc.iv,
    lastSenderId: currentUser.uid,
    unreadCount: 0,
    isPinned: false,
    isMuted: false,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${invite.chatId}/members/${currentUser.uid}`);
  }

  // Non-fatal system announcement inside the room
  try {
    const sysEnc = await encryptMessagePayload(roomKey, {
      text: `${currentUser.displayName} joined using this group's invite link.`,
    });
    const sysId = makeId('msg');
    await setDoc(doc(db, 'chats', invite.chatId, 'messages', sysId), {
      messageId: sysId,
      chatId: invite.chatId,
      senderId: currentUser.uid,
      senderName: currentUser.displayName.slice(0, 80),
      kind: 'system',
      ciphertext: sysEnc.ciphertext,
      iv: sysEnc.iv,
      replyToId: '',
      replyPreviewCiphertext: '',
      replyPreviewIv: '',
      hasAttachment: false,
      chunkCount: 0,
      isDeleted: false,
      expiresAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if group is in announcements-only mode
  }

  return invite.chatId;
}

export async function setEventRsvp(params: {
  chatId: string;
  eventId: string;
  userId: string;
  userName: string;
  status: 'going' | 'maybe' | 'cant_go';
  existingRsvp?: EventRsvp;
}): Promise<void> {
  const { chatId, eventId, userId, userName, status, existingRsvp } = params;
  const rsvpId = `${eventId}_${userId}`;
  const ref = doc(db, 'chats', chatId, 'eventRsvps', rsvpId);
  try {
    if (existingRsvp?.status === status) {
      await deleteDoc(ref);
      return;
    }
    if (existingRsvp) {
      await updateDoc(ref, {
        status,
        userName: userName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        rsvpId,
        chatId,
        eventId,
        userId,
        userName: userName.slice(0, 80),
        status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}/eventRsvps/${rsvpId}`);
  }
}

export async function createBroadcastList(
  ownerUid: string,
  name: string,
  recipientUids: string[],
): Promise<string> {
  const cleanName = name.trim().slice(0, 100) || 'Broadcast List';
  const uniqueRecipients = Array.from(new Set(recipientUids.filter((u) => u && u !== ownerUid))).slice(
    0,
    50,
  );
  if (uniqueRecipients.length === 0) {
    throw new Error('Select at least 1 recipient for your broadcast list.');
  }
  const broadcastId = makeId('bc');
  try {
    await setDoc(doc(db, 'users', ownerUid, 'broadcasts', broadcastId), {
      broadcastId,
      ownerId: ownerUid,
      name: cleanName,
      recipientUids: uniqueRecipients,
      recipientCount: uniqueRecipients.length,
      lastBroadcastText: '',
      lastBroadcastAtMs: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${ownerUid}/broadcasts/${broadcastId}`);
  }
  return broadcastId;
}

export async function updateBroadcastList(
  ownerUid: string,
  broadcastId: string,
  name: string,
  recipientUids: string[],
): Promise<void> {
  const cleanName = name.trim().slice(0, 100) || 'Broadcast List';
  const uniqueRecipients = Array.from(new Set(recipientUids.filter((u) => u && u !== ownerUid))).slice(
    0,
    50,
  );
  if (uniqueRecipients.length === 0) {
    throw new Error('Broadcast list must have at least 1 recipient.');
  }
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'broadcasts', broadcastId), {
      name: cleanName,
      recipientUids: uniqueRecipients,
      recipientCount: uniqueRecipients.length,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${ownerUid}/broadcasts/${broadcastId}`);
  }
}

export async function deleteBroadcastList(ownerUid: string, broadcastId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'broadcasts', broadcastId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${ownerUid}/broadcasts/${broadcastId}`);
  }
}

export async function sendBroadcastMessage(params: {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  broadcast: BroadcastList;
  kind: 'text' | 'image';
  payload: MessagePlaintextPayload;
  blockedUids?: Set<string>;
  getRoomKey: (chatId: string) => Promise<CryptoKey>;
}): Promise<{ deliveredCount: number; skippedCount: number }> {
  const { currentUser, myKeys, broadcast, kind, payload, blockedUids, getRoomKey } = params;
  let deliveredCount = 0;
  let skippedCount = 0;

  for (const recipientUid of broadcast.recipientUids) {
    if (!recipientUid || recipientUid === currentUser.uid || blockedUids?.has(recipientUid)) {
      skippedCount += 1;
      continue;
    }
    try {
      const peerSnap = await getDoc(doc(db, 'userDirectory', recipientUid));
      if (!peerSnap.exists()) {
        skippedCount += 1;
        continue;
      }
      const peer = peerSnap.data() as DirectoryUser;
      const chatId = await createOrGetDirectChat(currentUser, peer, myKeys);
      const roomKey = await getRoomKey(chatId);
      await sendEncryptedMessage({
        chatId,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        kind,
        payload,
        roomKey,
        memberUids: [currentUser.uid, peer.uid],
        disappearingSeconds: 0,
      });
      deliveredCount += 1;
    } catch {
      skippedCount += 1;
    }
  }

  const summary =
    kind === 'image'
      ? payload.text
        ? `Photo: ${payload.text}`
        : 'Photo broadcast'
      : payload.text;

  try {
    await updateDoc(doc(db, 'users', currentUser.uid, 'broadcasts', broadcast.broadcastId), {
      lastBroadcastText: summary.trim().slice(0, 300),
      lastBroadcastAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal metadata update
  }

  return { deliveredCount, skippedCount };
}

export interface ChatStorageStats {
  chatId: string;
  title: string;
  avatarUrl: string;
  type: 'direct' | 'group';
  messageCount: number;
  photoCount: number;
  audioCount: number;
  fileCount: number;
  estimatedBytes: number;
}

export async function collectStorageBreakdown(params: {
  inbox: InboxItem[];
  ensureRoomKey: (chatId: string) => Promise<CryptoKey>;
}): Promise<{
  chats: ChatStorageStats[];
  totalRemoteBytes: number;
  localCacheBytes: number;
  wallpaperCacheBytes: number;
  draftBytes: number;
}> {
  const { inbox, ensureRoomKey } = params;
  const chats: ChatStorageStats[] = [];
  let totalRemoteBytes = 0;

  for (const item of inbox.slice(0, 30)) {
    let messageCount = 0;
    let photoCount = 0;
    let audioCount = 0;
    let fileCount = 0;
    let estimatedBytes = 0;

    try {
      const rk = await ensureRoomKey(item.chatId);
      const msgsSnap = await getDocs(
        query(collection(db, 'chats', item.chatId, 'messages'), limit(80)),
      );
      const clearedAtMs = item.clearedAtMs || 0;
      for (const d of msgsSnap.docs) {
        const raw = d.data() as EncryptedMessageDoc;
        const createdAtMs = raw.createdAt ? raw.createdAt.toMillis() : 0;
        if (clearedAtMs > 0 && createdAtMs > 0 && createdAtMs <= clearedAtMs) continue;
        messageCount += 1;
        estimatedBytes += (raw.ciphertext?.length || 0) + (raw.chunkCount || 0) * 280000;
        if (raw.kind === 'image') photoCount += 1;
        else if (raw.kind === 'audio') audioCount += 1;
        else if (raw.kind === 'file') fileCount += 1;
        // Reference rk to verify decryption eligibility silently
        if (!rk) break;
      }
    } catch {
      // Ignore chats where key cannot be unwrapped
    }

    totalRemoteBytes += estimatedBytes;
    chats.push({
      chatId: item.chatId,
      title: item.title,
      avatarUrl: item.avatarUrl,
      type: item.type,
      messageCount,
      photoCount,
      audioCount,
      fileCount,
      estimatedBytes,
    });
  }

  let wallpaperCacheBytes = 0;
  let draftBytes = 0;
  let localCacheBytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      const v = localStorage.getItem(k) || '';
      const size = k.length + v.length;
      if (k.startsWith('cipherline_wallpaper')) {
        wallpaperCacheBytes += size;
      } else if (k.includes('draft')) {
        draftBytes += size;
      }
      if (k.startsWith('cipherline_') || k.startsWith('cl_')) {
        localCacheBytes += size;
      }
    }
  } catch {
    // ignore storage access issues
  }

  chats.sort((a, b) => b.estimatedBytes - a.estimatedBytes);
  return {
    chats,
    totalRemoteBytes,
    localCacheBytes,
    wallpaperCacheBytes,
    draftBytes,
  };
}

export function clearLocalMediaAndDraftCaches(): void {
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (
        k.startsWith('cipherline_wallpaper_img_') ||
        k.startsWith('cipherline_wallpaper_chat_') ||
        k.startsWith('cipherline_draft_')
      ) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }
    window.dispatchEvent(new Event('cipherline-drafts-change'));
  } catch {
    // ignore
  }
}

export async function buildFullAccountBackup(params: {
  currentUser: DirectoryUser;
  inbox: InboxItem[];
  starred: StarredMessage[];
  broadcasts: BroadcastList[];
  ensureRoomKey: (chatId: string) => Promise<CryptoKey>;
}): Promise<string> {
  const { currentUser, inbox, starred, broadcasts, ensureRoomKey } = params;
  const exportedChats: {
    chatId: string;
    title: string;
    type: 'direct' | 'group';
    messages: {
      senderName: string;
      kind: string;
      text: string;
      fileName?: string;
      createdAtIso: string;
    }[];
  }[] = [];

  for (const item of inbox.slice(0, 40)) {
    try {
      const rk = await ensureRoomKey(item.chatId);
      const msgsSnap = await getDocs(
        query(
          collection(db, 'chats', item.chatId, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(120),
        ),
      );
      const clearedAtMs = item.clearedAtMs || 0;
      const decryptedList: {
        senderName: string;
        kind: string;
        text: string;
        fileName?: string;
        createdAtIso: string;
      }[] = [];
      for (const d of msgsSnap.docs) {
        const raw = d.data() as EncryptedMessageDoc;
        const msg = await decryptMessageDoc(raw, rk);
        if (clearedAtMs > 0 && msg.createdAtMs <= clearedAtMs) continue;
        if (msg.viewOnce) continue;
        const text =
          msg.kind === 'event'
            ? `[Event] ${msg.payload.eventTitle || ''} @ ${msg.payload.eventStartsAtMs ? new Date(msg.payload.eventStartsAtMs).toISOString() : ''}`
            : msg.kind === 'contact'
              ? `[Contact] ${msg.payload.contactName || ''} (@${msg.payload.contactHandle || ''})`
              : msg.kind === 'location'
                ? `[Location] ${msg.payload.locationLabel || ''} (${msg.payload.locationLat}, ${msg.payload.locationLng})`
                : msg.payload.text || '';
        decryptedList.push({
          senderName: msg.senderName,
          kind: msg.kind,
          text,
          ...(msg.payload.fileName ? { fileName: msg.payload.fileName } : {}),
          createdAtIso: new Date(msg.createdAtMs).toISOString(),
        });
      }
      exportedChats.push({
        chatId: item.chatId,
        title: item.title,
        type: item.type,
        messages: decryptedList,
      });
    } catch {
      // Skip chats where room key is unavailable
    }
  }

  const backupPayload = {
    app: 'CipherLine',
    version: 1,
    exportedAtIso: new Date().toISOString(),
    account: {
      uid: currentUser.uid,
      displayName: currentUser.displayName,
      handle: currentUser.handle,
      about: currentUser.about,
      keyFingerprint: currentUser.keyFingerprint,
    },
    starredMessages: starred.map((s) => ({
      chatTitle: s.chatTitle,
      senderName: s.senderName,
      previewText: s.previewText,
    })),
    broadcastLists: broadcasts.map((b) => ({
      name: b.name,
      recipientCount: b.recipientCount,
      lastBroadcastText: b.lastBroadcastText,
    })),
    chats: exportedChats,
  };

  return JSON.stringify(backupPayload, null, 2);
}

export async function toggleFavoriteInbox(
  uid: string,
  chatId: string,
  isFavorite: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      isFavorite,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function updateInboxListTags(
  uid: string,
  chatId: string,
  listTags: string[],
): Promise<void> {
  const cleanTags = Array.from(
    new Set(listTags.map((t) => t.trim().slice(0, 32)).filter(Boolean)),
  ).slice(0, 10);
  try {
    await updateDoc(doc(db, 'users', uid, 'inbox', chatId), {
      listTags: cleanTags,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox/${chatId}`);
  }
}

export async function updateCustomChatLists(
  uid: string,
  currentPrefs: UserPreferences,
  customLists: string[],
): Promise<void> {
  await saveUserPreferences(uid, {
    ...currentPrefs,
    customLists,
  });
}

export function buildCallLinkUrl(linkId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/#callLink=${encodeURIComponent(linkId)}`;
}

export function parseCallLinkInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (/^cl_[a-zA-Z0-9_-]{4,80}$/.test(trimmed)) return trimmed;
  try {
    const url = trimmed.startsWith('http')
      ? new URL(trimmed)
      : new URL(
          trimmed.startsWith('?') || trimmed.startsWith('#') || trimmed.startsWith('/')
            ? `https://cipherline.local/${trimmed.replace(/^\//, '')}`
            : `https://cipherline.local/#${trimmed}`,
        );
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const code = hashParams.get('callLink') || url.searchParams.get('callLink') || '';
    if (code && /^[a-zA-Z0-9_-]{1,128}$/.test(code)) {
      return code;
    }
  } catch {
    // ignore invalid format
  }
  return null;
}

export async function createShareableCallLink(params: {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  callType: 'voice' | 'video';
  title?: string;
}): Promise<{ link: CallLink; url: string }> {
  const { currentUser, myKeys, callType, title } = params;
  const linkId = makeId('cl');
  const chatId = makeId('callchat');
  const callId = makeId('call');
  const cleanTitle = (
    title?.trim() || `${currentUser.displayName}'s ${callType === 'video' ? 'Video' : 'Voice'} Call`
  ).slice(0, 100);

  const roomKey = await generateRoomKey();
  const wrapped = await wrapRoomKeyForMember(roomKey, myKeys.privateKey, myKeys.publicKeyJwk);

  const batch = writeBatch(db);
  batch.set(doc(db, 'chats', chatId), {
    chatId,
    type: 'group',
    title: cleanTitle,
    description: 'Call link room',
    avatarUrl: currentUser.avatarUrl.slice(0, 150000),
    createdBy: currentUser.uid,
    disappearingSeconds: 0,
    memberCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'chats', chatId, 'members', currentUser.uid), {
    uid: currentUser.uid,
    chatId,
    role: 'admin',
    displayName: currentUser.displayName.slice(0, 80),
    avatarUrl: currentUser.avatarUrl.slice(0, 150000),
    publicKeyJwk: myKeys.publicKeyJwk,
    wrappedRoomKey: wrapped.wrappedRoomKey,
    wrapIv: wrapped.wrapIv,
    wrappedByUid: currentUser.uid,
    wrappedByPubKeyJwk: myKeys.publicKeyJwk,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'chats', chatId, 'calls', callId), {
    callId,
    chatId,
    callerId: currentUser.uid,
    callerName: currentUser.displayName.slice(0, 80),
    callType,
    status: 'ringing',
    offerSdp: '',
    answerSdp: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'callLinks', linkId), {
    linkId,
    chatId,
    callId,
    callType,
    title: cleanTitle,
    createdBy: currentUser.uid,
    createdByName: currentUser.displayName.slice(0, 80),
    createdByAvatar: currentUser.avatarUrl.slice(0, 150000),
    revoked: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `callLinks/${linkId}`);
  }

  return {
    link: {
      linkId,
      chatId,
      callId,
      callType,
      title: cleanTitle,
      createdBy: currentUser.uid,
      createdByName: currentUser.displayName,
      createdByAvatar: currentUser.avatarUrl,
      revoked: false,
      createdAt: null,
      updatedAt: null,
    },
    url: buildCallLinkUrl(linkId),
  };
}

export async function fetchCallLinkPreview(linkId: string): Promise<CallLink | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(linkId)) return null;
  try {
    const snap = await getDoc(doc(db, 'callLinks', linkId));
    return snap.exists() ? (snap.data() as CallLink) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `callLinks/${linkId}`);
    return null;
  }
}

export async function fetchMyCallLinks(uid: string): Promise<CallLink[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'callLinks'), where('createdBy', '==', uid), limit(20)),
    );
    return snap.docs
      .map((d) => d.data() as CallLink)
      .filter((l) => !l.revoked)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch {
    return [];
  }
}

export async function revokeCallLink(linkId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'callLinks', linkId), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `callLinks/${linkId}`);
  }
}

export async function joinCallLinkRoom(params: {
  linkId: string;
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
}): Promise<CallLink> {
  const { linkId, currentUser, myKeys } = params;
  const linkSnap = await getDoc(doc(db, 'callLinks', linkId));
  if (!linkSnap.exists()) {
    throw new Error('This call link could not be found.');
  }
  const link = linkSnap.data() as CallLink;
  if (link.revoked) {
    throw new Error('This call link has expired or been revoked.');
  }

  const existingMember = await getDoc(
    doc(db, 'chats', link.chatId, 'members', currentUser.uid),
  );
  if (!existingMember.exists()) {
    const placeholderRoomKey = await generateRoomKey();
    const wrapped = await wrapRoomKeyForMember(
      placeholderRoomKey,
      myKeys.privateKey,
      myKeys.publicKeyJwk,
    );
    const batch = writeBatch(db);
    batch.set(doc(db, 'chats', link.chatId, 'members', currentUser.uid), {
      uid: currentUser.uid,
      chatId: link.chatId,
      role: 'member',
      displayName: currentUser.displayName.slice(0, 80),
      avatarUrl: currentUser.avatarUrl.slice(0, 150000),
      publicKeyJwk: myKeys.publicKeyJwk,
      wrappedRoomKey: wrapped.wrappedRoomKey,
      wrapIv: wrapped.wrapIv,
      wrappedByUid: currentUser.uid,
      wrappedByPubKeyJwk: myKeys.publicKeyJwk,
      joinedViaCallLink: link.linkId,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'chats', link.chatId), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `chats/${link.chatId}/members/${currentUser.uid}`);
    }
  }

  return link;
}

export async function archiveAllInboxChats(uid: string, inbox: InboxItem[]): Promise<number> {
  const toArchive = inbox.filter((c) => !c.isArchived && !c.isLocked && c.chatId !== `notes_${uid}`);
  if (toArchive.length === 0) return 0;
  const batch = writeBatch(db);
  for (const item of toArchive.slice(0, 100)) {
    batch.update(doc(db, 'users', uid, 'inbox', item.chatId), {
      isArchived: true,
      isPinned: false,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/inbox`);
  }
  return toArchive.length;
}

export function buildAccountInfoReport(params: {
  user: DirectoryUser;
  prefs: UserPreferences;
  devicesCount: number;
  blockedCount: number;
  chatsCount: number;
}): string {
  return JSON.stringify(
    {
      reportType: 'CipherLine Account Information Report',
      generatedAtIso: new Date().toISOString(),
      profile: {
        uid: params.user.uid,
        displayName: params.user.displayName,
        handle: params.user.handle,
        about: params.user.about,
        keyFingerprint: params.user.keyFingerprint,
        discoverable: params.user.discoverable,
      },
      privacySettings: {
        lastSeenVisibility: params.prefs.lastSeenVisibility || 'everyone',
        profilePhotoVisibility: params.prefs.profilePhotoVisibility || 'everyone',
        aboutVisibility: params.prefs.aboutVisibility || 'everyone',
        groupsAddVisibility: params.prefs.groupsAddVisibility || 'everyone',
        statusPrivacy: params.prefs.statusPrivacy || 'contacts',
        readReceipts: params.prefs.readReceipts,
        defaultDisappearingSeconds: params.prefs.defaultDisappearingSeconds,
        silenceUnknownCallers: Boolean(params.prefs.silenceUnknownCallers),
        protectIpInCalls: Boolean(params.prefs.protectIpInCalls),
        securityNotifications: params.prefs.securityNotifications !== false,
      },
      summaryCounts: {
        activeConversations: params.chatsCount,
        linkedDevices: params.devicesCount,
        blockedContacts: params.blockedCount,
      },
    },
    null,
    2,
  );
}

export async function createCommunity(params: {
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  name: string;
  description: string;
  initialMembers: DirectoryUser[];
  existingLinkedChatIds?: string[];
  avatarUrl?: string;
}): Promise<Community> {
  const { currentUser, myKeys, name, description, initialMembers, existingLinkedChatIds = [], avatarUrl } = params;
  const communityId = makeId('comm');
  const cleanName = name.trim().slice(0, 100) || 'New Community';
  const cleanDesc = description.trim().slice(0, 300);
  const cleanAvatar = (avatarUrl || '/src/assets/images/group_abstract_avatar_1797137952027.jpg').slice(0, 150000);

  const uniquePeers = initialMembers.filter((m) => m.uid && m.uid !== currentUser.uid).slice(0, 49);
  const announcementChatId = await createGroupChat(
    currentUser,
    `${cleanName} · Announcements`,
    cleanDesc || `Official announcements for ${cleanName}`,
    uniquePeers,
    0,
    myKeys,
  );

  // Set announcement chat to admins-only mode for authentic WhatsApp Community behavior
  try {
    await updateDoc(doc(db, 'chats', announcementChatId), {
      announcementsOnly: true,
      avatarUrl: cleanAvatar,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }

  const memberUids = Array.from(new Set([currentUser.uid, ...uniquePeers.map((m) => m.uid)])).slice(0, 50);
  const linkedChatIds = Array.from(new Set(existingLinkedChatIds.filter(Boolean))).slice(0, 20);

  const payload = {
    communityId,
    name: cleanName,
    description: cleanDesc,
    avatarUrl: cleanAvatar,
    createdBy: currentUser.uid,
    createdByName: currentUser.displayName.slice(0, 80),
    announcementChatId,
    linkedChatIds,
    memberUids,
    memberCount: memberUids.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'communities', communityId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communities/${communityId}`);
  }

  return {
    ...payload,
    createdAt: null,
    updatedAt: null,
  };
}

export async function addSubgroupToCommunity(params: {
  community: Community;
  currentUser: DirectoryUser;
  myKeys: IdentityKeyBundle;
  groupTitle: string;
  groupDescription: string;
  peers: DirectoryUser[];
}): Promise<string> {
  const { community, currentUser, myKeys, groupTitle, groupDescription, peers } = params;
  const newChatId = await createGroupChat(
    currentUser,
    groupTitle,
    groupDescription,
    peers,
    0,
    myKeys,
  );

  const nextLinked = Array.from(new Set([...community.linkedChatIds, newChatId])).slice(0, 20);
  const nextMembers = Array.from(
    new Set([...community.memberUids, ...peers.map((p) => p.uid)]),
  ).slice(0, 50);

  try {
    await updateDoc(doc(db, 'communities', community.communityId), {
      linkedChatIds: nextLinked,
      memberUids: nextMembers,
      memberCount: nextMembers.length,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${community.communityId}`);
  }
  return newChatId;
}

export async function linkExistingGroupToCommunity(
  community: Community,
  chatId: string,
): Promise<void> {
  const nextLinked = Array.from(new Set([...community.linkedChatIds, chatId])).slice(0, 20);
  try {
    await updateDoc(doc(db, 'communities', community.communityId), {
      linkedChatIds: nextLinked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${community.communityId}`);
  }
}

export async function leaveOrDeleteCommunity(
  community: Community,
  uid: string,
): Promise<void> {
  try {
    if (community.createdBy === uid) {
      await deleteDoc(doc(db, 'communities', community.communityId));
      return;
    }
    const remaining = community.memberUids.filter((id) => id !== uid);
    if (remaining.length === 0) {
      await deleteDoc(doc(db, 'communities', community.communityId));
      return;
    }
    await updateDoc(doc(db, 'communities', community.communityId), {
      memberUids: remaining,
      memberCount: remaining.length,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${community.communityId}`);
  }
}

export async function createChannel(params: {
  currentUser: DirectoryUser;
  name: string;
  description: string;
  category: Channel['category'];
  avatarUrl?: string;
  isPaidChannel?: boolean;
  subscriptionPriceUsd?: number;
}): Promise<Channel> {
  const {
    currentUser,
    name,
    description,
    category,
    avatarUrl,
    isPaidChannel = false,
    subscriptionPriceUsd = 0,
  } = params;
  const channelId = makeId('chn');
  const cleanName = name.trim().slice(0, 100) || 'CipherLine Channel';
  const cleanDesc = description.trim().slice(0, 300);
  const cleanAvatar = (avatarUrl || currentUser.avatarUrl || '').slice(0, 150000);
  const cleanPrice = isPaidChannel
    ? Math.min(500, Math.max(0.5, Number(subscriptionPriceUsd) || 2.99))
    : 0;

  const payload = {
    channelId,
    name: cleanName,
    description: cleanDesc,
    avatarUrl: cleanAvatar,
    category,
    verified: false,
    createdBy: currentUser.uid,
    createdByName: currentUser.displayName.slice(0, 80),
    followerUids: [currentUser.uid],
    followerCount: 1,
    lastPostText: isPaidChannel
      ? `Creator channel ($${cleanPrice.toFixed(2)}/mo) · Tap Subscribe for access`
      : 'Channel created · Tap Follow for updates',
    lastPostAtMs: Date.now(),
    isPaidChannel: Boolean(isPaidChannel),
    subscriptionPriceUsd: cleanPrice,
    isPromoted: false,
    promotedUntilMs: 0,
    paidSubscriberUids: [currentUser.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'channels', channelId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${channelId}`);
  }

  return {
    ...payload,
    createdAt: null,
    updatedAt: null,
  };
}

export async function toggleFollowChannel(channel: Channel, uid: string): Promise<void> {
  const isFollowing = channel.followerUids.includes(uid);
  const nextUids = isFollowing
    ? channel.followerUids.filter((id) => id !== uid)
    : Array.from(new Set([...channel.followerUids, uid])).slice(0, 200);
  const nextCount = Math.max(0, isFollowing ? channel.followerCount - 1 : channel.followerCount + 1);
  try {
    await updateDoc(doc(db, 'channels', channel.channelId), {
      followerUids: nextUids,
      followerCount: nextCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channel.channelId}`);
  }
}

export async function postChannelUpdate(params: {
  channel: Channel;
  authorUid: string;
  authorName: string;
  kind: 'text' | 'image';
  text: string;
  mediaDataUrl?: string;
}): Promise<ChannelPost> {
  const postId = makeId('cpost');
  const cleanText = params.text.trim().slice(0, 1000);
  const cleanMedia = (params.mediaDataUrl || '').slice(0, 600000);
  const batch = writeBatch(db);
  const postData = {
    postId,
    channelId: params.channel.channelId,
    authorUid: params.authorUid,
    authorName: params.authorName.slice(0, 80),
    kind: params.kind,
    text: cleanText,
    mediaDataUrl: cleanMedia,
    reactionHeart: 0,
    reactionThumbs: 0,
    reactionFire: 0,
    reactionClap: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'channels', params.channel.channelId, 'posts', postId), postData);
  batch.update(doc(db, 'channels', params.channel.channelId), {
    lastPostText: (cleanText || (params.kind === 'image' ? 'Photo update' : 'New update')).slice(0, 300),
    lastPostAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `channels/${params.channel.channelId}/posts/${postId}`);
  }

  return {
    ...postData,
    createdAt: null,
    updatedAt: null,
  };
}

export async function reactToChannelPost(
  channelId: string,
  postId: string,
  field: 'reactionHeart' | 'reactionThumbs' | 'reactionFire' | 'reactionClap',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'channels', channelId, 'posts', postId), {
      [field]: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channelId}/posts/${postId}`);
  }
}

export async function deleteChannelPost(channelId: string, postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'channels', channelId, 'posts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}/posts/${postId}`);
  }
}

export async function deleteChannel(channelId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'channels', channelId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}`);
  }
}


