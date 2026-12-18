import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  or,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { writeAdminAuditLog } from './adminService';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  AwayScheduleMode,
  BusinessCatalogItem,
  Channel,
  MonetizationConfig,
  MonetizationOrder,
  OrderItemType,
  OrderPaymentMethod,
  OrderStatus,
  OrgWorkspace,
  PlanTier,
  PlatformConfig,
  UserEntitlement,
} from './types';

function makeMonetizationId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export const DEFAULT_MONETIZATION_CONFIG: MonetizationConfig = {
  configId: 'global',
  proMonthlyUsd: 4.99,
  proYearlyUsd: 49.99,
  businessMonthlyUsd: 14.99,
  orgSeatMonthlyUsd: 8,
  channelBoostDailyUsd: 9.99,
  platformFeePct: 10,
  transactionFeePct: 2.5,
  freeMaxAttachmentMb: 2,
  proMaxAttachmentMb: 6,
  freeMaxGroupMembers: 25,
  proMaxGroupMembers: 50,
  sponsorBannerEnabled: true,
  sponsorTitle: 'Grow on CipherLine Business',
  sponsorBody:
    'Launch your verified storefront, accept instant encrypted bookings & payments, and unlock 6 MB file sharing.',
  sponsorCtaLabel: 'Upgrade Business',
  sponsorChannelId: '',
  sponsorContactUid: '',
  upiId: '',
  paymentGatewayLabel: 'Stripe & UPI',
  updatedBy: 'system',
  updatedAt: null,
};

export function createEmptyEntitlement(uid: string): UserEntitlement {
  return {
    uid,
    planTier: 'free',
    verifiedBusiness: false,
    proExpiresAtMs: 0,
    maxAttachmentMbOverride: 0,
    unlockedStickerPacks: [],
    orgId: '',
    businessName: '',
    businessCategory: '',
    businessDescription: '',
    businessAddress: '',
    businessHours: '',
    businessWebsite: '',
    businessCatalogSummary: '',
    bookingRateUsd: 0,
    payoutUpi: '',
    businessEmail: '',
    businessCatalogItems: [],
    greetingEnabled: false,
    greetingText: '',
    awayEnabled: false,
    awayText: '',
    awaySchedule: 'outside_hours',
    creatorBio: '',
    creatorPaidCallRateUsd: 0,
    updatedBy: uid,
    updatedAt: null,
  };
}

export function sanitizeSafePaymentUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const normalized = /^https?:\/\//i.test(trimmed) || /^upi:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.includes('.') && !trimmed.includes(' ')
        ? `https://${trimmed}`
        : '';
    if (!normalized) return '';
    const parsed = new URL(normalized);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'upi:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function getEffectivePlanTier(
  entitlement: UserEntitlement | null | undefined,
  isAdmin = false,
): PlanTier {
  if (isAdmin) return 'enterprise';
  if (!entitlement) return 'free';
  if (entitlement.planTier === 'free') return 'free';
  if (entitlement.proExpiresAtMs > 0 && entitlement.proExpiresAtMs < Date.now()) {
    return 'free';
  }
  return entitlement.planTier;
}

export function isProOrHigherActive(
  entitlement: UserEntitlement | null | undefined,
  isAdmin = false,
): boolean {
  return getEffectivePlanTier(entitlement, isAdmin) !== 'free';
}

export function isStickerPackUnlocked(
  packId: string,
  entitlement: UserEntitlement | null | undefined,
  isAdmin = false,
): boolean {
  if (packId === 'greetings' || packId === 'reactions' || packId === 'celebrations') {
    return true;
  }
  if (isAdmin) return true;
  const tier = getEffectivePlanTier(entitlement, false);
  if (tier === 'business' || tier === 'enterprise') return true;
  return Boolean(entitlement?.unlockedStickerPacks?.includes(packId));
}

export function getEffectiveMaxAttachmentMb(
  platformConfig: PlatformConfig,
  monetizationConfig: MonetizationConfig,
  entitlement: UserEntitlement | null | undefined,
  isAdmin = false,
): number {
  if (isAdmin) {
    return Math.max(platformConfig.maxAttachmentMb, monetizationConfig.proMaxAttachmentMb, 6);
  }
  if (entitlement && entitlement.maxAttachmentMbOverride > 0) {
    return Math.min(10, Math.max(0.25, entitlement.maxAttachmentMbOverride));
  }
  if (isProOrHigherActive(entitlement, false)) {
    return Math.min(10, Math.max(platformConfig.maxAttachmentMb, monetizationConfig.proMaxAttachmentMb));
  }
  return Math.min(10, Math.min(platformConfig.maxAttachmentMb, monetizationConfig.freeMaxAttachmentMb));
}

export function getEffectiveMaxGroupMembers(
  platformConfig: PlatformConfig,
  monetizationConfig: MonetizationConfig,
  entitlement: UserEntitlement | null | undefined,
  isAdmin = false,
): number {
  if (isAdmin || isProOrHigherActive(entitlement, false)) {
    return Math.min(50, Math.max(platformConfig.maxGroupMembers, monetizationConfig.proMaxGroupMembers));
  }
  return Math.min(50, Math.min(platformConfig.maxGroupMembers, monetizationConfig.freeMaxGroupMembers));
}

export async function fetchServerCheckoutSupport(): Promise<{
  stripeConfigured: boolean;
  appUrlConfigured: boolean;
}> {
  try {
    const res = await fetch('/api/monetization/config');
    if (!res.ok) return { stripeConfigured: false, appUrlConfigured: false };
    const data = (await res.json()) as {
      stripeConfigured?: boolean;
      appUrlConfigured?: boolean;
    };
    return {
      stripeConfigured: Boolean(data.stripeConfigured),
      appUrlConfigured: Boolean(data.appUrlConfigured),
    };
  } catch {
    return { stripeConfigured: false, appUrlConfigured: false };
  }
}

export function subscribeMonetizationConfig(
  callback: (config: MonetizationConfig) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'monetizationConfig', 'global'),
    (snap) => {
      if (!snap.exists()) {
        callback(DEFAULT_MONETIZATION_CONFIG);
        return;
      }
      callback({
        ...DEFAULT_MONETIZATION_CONFIG,
        ...(snap.data() as Partial<MonetizationConfig>),
        configId: 'global',
      });
    },
    (err) => {
      const code = (err as { code?: string })?.code;
      if (code !== 'permission-denied') {
        handleFirestoreError(err, OperationType.GET, 'monetizationConfig/global');
      }
      callback(DEFAULT_MONETIZATION_CONFIG);
    },
  );
}

export function subscribeUserEntitlement(
  uid: string | null | undefined,
  callback: (entitlement: UserEntitlement | null) => void,
): Unsubscribe {
  if (!uid) {
    callback(null);
    return () => undefined;
  }
  return onSnapshot(
    doc(db, 'userEntitlements', uid),
    (snap) => {
      if (!snap.exists()) {
        callback(createEmptyEntitlement(uid));
        return;
      }
      callback({
        ...createEmptyEntitlement(uid),
        ...(snap.data() as Partial<UserEntitlement>),
        uid,
      });
    },
    (err) => {
      const code = (err as { code?: string })?.code;
      if (code !== 'permission-denied') {
        handleFirestoreError(err, OperationType.GET, `userEntitlements/${uid}`);
      }
      callback(createEmptyEntitlement(uid));
    },
  );
}

export function subscribeMyOrders(
  uid: string | null | undefined,
  callback: (orders: MonetizationOrder[]) => void,
): Unsubscribe {
  if (!uid) {
    callback([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'monetizationOrders'),
    or(where('buyerUid', '==', uid), where('sellerUid', '==', uid)),
    orderBy('updatedAt', 'desc'),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(snap.docs.map((d) => d.data() as MonetizationOrder));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'monetizationOrders');
    },
  );
}

export function subscribeOrderById(
  orderId: string | null | undefined,
  callback: (order: MonetizationOrder | null) => void,
): Unsubscribe {
  if (!orderId) {
    callback(null);
    return () => undefined;
  }
  return onSnapshot(
    doc(db, 'monetizationOrders', orderId),
    (snap) => {
      callback(snap.exists() ? (snap.data() as MonetizationOrder) : null);
    },
    () => callback(null),
  );
}

export function subscribeOrgWorkspaces(
  uid: string | null | undefined,
  callback: (orgs: OrgWorkspace[]) => void,
): Unsubscribe {
  if (!uid) {
    callback([]);
    return () => undefined;
  }
  const q = query(
    collection(db, 'orgWorkspaces'),
    where('memberUids', 'array-contains', uid),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(snap.docs.map((d) => d.data() as OrgWorkspace));
    },
    (err) => {
      const code = (err as { code?: string })?.code;
      if (code !== 'permission-denied') {
        handleFirestoreError(err, OperationType.LIST, 'orgWorkspaces');
      }
      callback([]);
    },
  );
}

export async function saveBusinessProfile(
  uid: string,
  fields: Pick<
    UserEntitlement,
    | 'businessName'
    | 'businessCategory'
    | 'businessDescription'
    | 'businessAddress'
    | 'businessHours'
    | 'businessWebsite'
    | 'businessCatalogSummary'
    | 'bookingRateUsd'
    | 'payoutUpi'
  > & {
    businessEmail?: string;
    creatorBio?: string;
    creatorPaidCallRateUsd?: number;
  },
): Promise<void> {
  const ref = doc(db, 'userEntitlements', uid);
  const existing = await getDoc(ref);
  const cleanRate = Math.min(10000, Math.max(0, Number(fields.bookingRateUsd) || 0));
  const safeWebsite = fields.businessWebsite.trim()
    ? sanitizeSafePaymentUrl(fields.businessWebsite)
    : '';
  if (fields.businessWebsite.trim() && !safeWebsite) {
    throw new Error('Website must be a valid http(s) URL.');
  }

  const sanitizedFields: Record<string, unknown> = {
    businessName: fields.businessName.trim().slice(0, 100),
    businessCategory: fields.businessCategory.trim().slice(0, 60),
    businessDescription: fields.businessDescription.trim().slice(0, 400),
    businessAddress: fields.businessAddress.trim().slice(0, 160),
    businessHours: fields.businessHours.trim().slice(0, 80),
    businessWebsite: safeWebsite.slice(0, 200),
    businessCatalogSummary: fields.businessCatalogSummary.trim().slice(0, 500),
    bookingRateUsd: cleanRate,
    payoutUpi: fields.payoutUpi.trim().slice(0, 100),
    ...(fields.businessEmail !== undefined
      ? { businessEmail: fields.businessEmail.trim().slice(0, 140) }
      : {}),
    ...(fields.creatorBio !== undefined
      ? { creatorBio: fields.creatorBio.trim().slice(0, 240) }
      : {}),
    ...(fields.creatorPaidCallRateUsd !== undefined
      ? {
          creatorPaidCallRateUsd: Math.min(
            10000,
            Math.max(0, Number(fields.creatorPaidCallRateUsd) || 0),
          ),
        }
      : {}),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    if (!existing.exists()) {
      await setDoc(ref, {
        ...createEmptyEntitlement(uid),
        ...sanitizedFields,
      });
    } else {
      await updateDoc(ref, sanitizedFields);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userEntitlements/${uid}`);
  }
}

export async function saveBusinessCatalog(
  uid: string,
  items: BusinessCatalogItem[],
): Promise<BusinessCatalogItem[]> {
  const ref = doc(db, 'userEntitlements', uid);
  const existing = await getDoc(ref);
  const sanitizedItems: BusinessCatalogItem[] = items
    .map((item, idx) => ({
      id:
        String(item.id || '')
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 64) || `item_${Date.now().toString(36)}_${idx}`,
      title: String(item.title || '').trim().slice(0, 80),
      priceUsd: Math.min(50000, Math.max(0, Number(item.priceUsd) || 0)),
      category: String(item.category || '').trim().slice(0, 40) || 'Service',
      description: String(item.description || '').trim().slice(0, 200),
      inStock: item.inStock !== false,
    }))
    .filter((i) => i.title.length > 0)
    .slice(0, 12);

  const summary = sanitizedItems
    .slice(0, 5)
    .map((i) => `${i.title} ($${i.priceUsd.toFixed(2)})`)
    .join(' · ')
    .slice(0, 500);

  const updatePayload = {
    businessCatalogItems: sanitizedItems,
    businessCatalogSummary: summary,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    if (!existing.exists()) {
      await setDoc(ref, {
        ...createEmptyEntitlement(uid),
        ...updatePayload,
      });
    } else {
      await updateDoc(ref, updatePayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userEntitlements/${uid}`);
  }

  return sanitizedItems;
}

export async function saveBusinessAutomation(
  uid: string,
  fields: {
    greetingEnabled: boolean;
    greetingText: string;
    awayEnabled: boolean;
    awayText: string;
    awaySchedule: AwayScheduleMode;
  },
): Promise<void> {
  const ref = doc(db, 'userEntitlements', uid);
  const existing = await getDoc(ref);
  const payload = {
    greetingEnabled: Boolean(fields.greetingEnabled),
    greetingText: fields.greetingText.trim().slice(0, 300),
    awayEnabled: Boolean(fields.awayEnabled),
    awayText: fields.awayText.trim().slice(0, 300),
    awaySchedule: fields.awaySchedule,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    if (!existing.exists()) {
      await setDoc(ref, {
        ...createEmptyEntitlement(uid),
        ...payload,
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userEntitlements/${uid}`);
  }
}

export async function saveCreatorProfile(
  uid: string,
  fields: {
    creatorBio: string;
    creatorPaidCallRateUsd: number;
    payoutUpi: string;
  },
): Promise<void> {
  const ref = doc(db, 'userEntitlements', uid);
  const existing = await getDoc(ref);
  const payload = {
    creatorBio: fields.creatorBio.trim().slice(0, 240),
    creatorPaidCallRateUsd: Math.min(
      10000,
      Math.max(0, Number(fields.creatorPaidCallRateUsd) || 0),
    ),
    payoutUpi: fields.payoutUpi.trim().slice(0, 100),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  try {
    if (!existing.exists()) {
      await setDoc(ref, {
        ...createEmptyEntitlement(uid),
        ...payload,
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userEntitlements/${uid}`);
  }
}

export async function createMonetizationOrder(params: {
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  itemType: OrderItemType;
  itemId: string;
  itemTitle: string;
  billingCycle: 'one_time' | 'monthly' | 'yearly';
  amountUsd: number;
  feePct: number;
  currency?: string;
  paymentMethod: OrderPaymentMethod;
  gatewayRef?: string;
  chatId?: string;
  initialStatus?: 'pending' | 'awaiting_review';
}): Promise<MonetizationOrder> {
  const orderId = makeMonetizationId('ord');
  const amountUsd = Math.min(50000, Math.max(0.5, Number(params.amountUsd.toFixed(2))));
  const feePct = Math.min(50, Math.max(0, Number(params.feePct) || 0));
  const platformFeeUsd = Number(((amountUsd * feePct) / 100).toFixed(2));
  const netSellerUsd = Number(Math.max(0, amountUsd - platformFeeUsd).toFixed(2));

  const payload = {
    orderId,
    buyerUid: params.buyerUid,
    buyerName: params.buyerName.trim().slice(0, 80) || 'Customer',
    sellerUid: params.sellerUid,
    sellerName: params.sellerName.trim().slice(0, 80) || 'CipherLine Platform',
    itemType: params.itemType,
    itemId: params.itemId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'item',
    itemTitle: params.itemTitle.trim().slice(0, 120) || 'CipherLine Purchase',
    billingCycle: params.billingCycle,
    amountUsd,
    platformFeeUsd,
    netSellerUsd,
    currency: (params.currency || 'USD').slice(0, 8),
    paymentMethod: params.paymentMethod,
    gatewayRef: (params.gatewayRef || '').trim().slice(0, 200),
    chatId: (params.chatId || '').trim().slice(0, 128),
    status: params.initialStatus || 'pending',
    adminNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'monetizationOrders', orderId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `monetizationOrders/${orderId}`);
  }

  return {
    ...payload,
    createdAt: null,
    updatedAt: null,
  };
}

export async function createOrderAndMaybeCheckout(params: {
  buyerUid: string;
  buyerName: string;
  sellerUid: string;
  sellerName: string;
  itemType: OrderItemType;
  itemId: string;
  itemTitle: string;
  billingCycle: 'one_time' | 'monthly' | 'yearly';
  amountUsd: number;
  feePct: number;
  paymentMethod: OrderPaymentMethod;
  gatewayRef?: string;
  chatId?: string;
}): Promise<{
  order: MonetizationOrder;
  checkoutUrl: string | null;
  mode: 'stripe' | 'manual';
}> {
  const order = await createMonetizationOrder({
    ...params,
    initialStatus: params.gatewayRef?.trim() ? 'awaiting_review' : 'pending',
  });

  if (params.paymentMethod !== 'stripe') {
    return { order, checkoutUrl: null, mode: 'manual' };
  }

  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    return { order, checkoutUrl: null, mode: 'manual' };
  }

  try {
    const res = await fetch('/api/checkout/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        orderId: order.orderId,
        itemType: order.itemType,
        itemId: order.itemId,
        itemTitle: order.itemTitle,
        billingCycle: order.billingCycle,
        amountUsd: order.amountUsd,
      }),
    });
    if (!res.ok) {
      return { order, checkoutUrl: null, mode: 'manual' };
    }
    const data = (await res.json()) as {
      mode?: 'stripe' | 'manual';
      checkoutUrl?: string | null;
      sessionId?: string | null;
    };
    if (data.mode === 'stripe' && data.checkoutUrl) {
      if (data.sessionId) {
        await updateDoc(doc(db, 'monetizationOrders', order.orderId), {
          status: 'awaiting_review',
          paymentMethod: 'stripe',
          gatewayRef: data.sessionId.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      }
      return { order, checkoutUrl: data.checkoutUrl, mode: 'stripe' };
    }
    return { order, checkoutUrl: null, mode: 'manual' };
  } catch {
    return { order, checkoutUrl: null, mode: 'manual' };
  }
}

export async function startStripeCheckoutForExistingOrder(
  order: MonetizationOrder,
): Promise<{ checkoutUrl: string | null; mode: 'stripe' | 'manual' }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { checkoutUrl: null, mode: 'manual' };
  try {
    const res = await fetch('/api/checkout/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        orderId: order.orderId,
        itemType: order.itemType,
        itemId: order.itemId,
        itemTitle: order.itemTitle,
        billingCycle: order.billingCycle,
        amountUsd: order.amountUsd,
      }),
    });
    if (!res.ok) return { checkoutUrl: null, mode: 'manual' };
    const data = (await res.json()) as {
      mode?: 'stripe' | 'manual';
      checkoutUrl?: string | null;
      sessionId?: string | null;
    };
    if (data.mode === 'stripe' && data.checkoutUrl) {
      if (data.sessionId) {
        await updateDoc(doc(db, 'monetizationOrders', order.orderId), {
          status: 'awaiting_review',
          paymentMethod: 'stripe',
          gatewayRef: data.sessionId.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      }
      return { checkoutUrl: data.checkoutUrl, mode: 'stripe' };
    }
    return { checkoutUrl: null, mode: 'manual' };
  } catch {
    return { checkoutUrl: null, mode: 'manual' };
  }
}

export async function submitOrderPaymentProof(
  orderId: string,
  paymentMethod: OrderPaymentMethod,
  gatewayRef: string,
): Promise<void> {
  const cleanRef = gatewayRef.trim().slice(0, 200);
  if (!cleanRef) {
    throw new Error('Please enter a payment reference or transaction ID.');
  }
  try {
    await updateDoc(doc(db, 'monetizationOrders', orderId), {
      status: 'awaiting_review',
      paymentMethod,
      gatewayRef: cleanRef,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `monetizationOrders/${orderId}`);
  }
}

export async function sellerConfirmChatPayment(
  orderId: string,
  status: 'paid' | 'cancelled',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'monetizationOrders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `monetizationOrders/${orderId}`);
  }
}

export async function verifyStripeSessionAndRecord(params: {
  orderId: string;
  sessionId: string;
  isAdmin: boolean;
  actorUid: string;
  actorName: string;
}): Promise<{ verified: boolean; paid: boolean; activated: boolean }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { verified: false, paid: false, activated: false };

  const res = await fetch('/api/checkout/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      orderId: params.orderId,
      sessionId: params.sessionId,
    }),
  });
  if (!res.ok) {
    return { verified: false, paid: false, activated: false };
  }
  const data = (await res.json()) as {
    verified?: boolean;
    paid?: boolean;
    paymentStatus?: string;
  };
  if (!data.verified) {
    return { verified: false, paid: false, activated: false };
  }

  const orderSnap = await getDoc(doc(db, 'monetizationOrders', params.orderId));
  if (!orderSnap.exists()) {
    return { verified: true, paid: Boolean(data.paid), activated: false };
  }
  const order = orderSnap.data() as MonetizationOrder;

  if (data.paid && params.isAdmin) {
    await adminApproveAndActivateOrder(
      order,
      params.actorUid,
      params.actorName,
      `Stripe verified (${params.sessionId})`,
    );
    return { verified: true, paid: true, activated: true };
  }

  if (data.paid && order.status === 'pending') {
    await updateDoc(doc(db, 'monetizationOrders', order.orderId), {
      status: 'awaiting_review',
      paymentMethod: 'stripe',
      gatewayRef: `stripe:${params.sessionId}`.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  }

  return { verified: true, paid: Boolean(data.paid), activated: false };
}

export async function createOrgWorkspace(params: {
  ownerUid: string;
  ownerName: string;
  name: string;
  tagline: string;
  brandColor: string;
  seatsPurchased: number;
  seatPriceUsd: number;
}): Promise<OrgWorkspace> {
  const orgId = makeMonetizationId('org');
  const cleanColor = /^#[0-9a-fA-F]{3,8}$/.test(params.brandColor.trim())
    ? params.brandColor.trim()
    : '#00a884';
  const payload = {
    orgId,
    name: params.name.trim().slice(0, 100) || 'Team Workspace',
    tagline: params.tagline.trim().slice(0, 180) || 'Encrypted team messaging workspace',
    brandColor: cleanColor,
    ownerUid: params.ownerUid,
    ownerName: params.ownerName.trim().slice(0, 80) || 'Workspace Owner',
    memberUids: [params.ownerUid],
    seatsPurchased: Math.min(500, Math.max(1, Math.round(params.seatsPurchased) || 5)),
    seatPriceUsd: Math.min(500, Math.max(0, Number(params.seatPriceUsd) || 8)),
    status: 'trial' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'orgWorkspaces', orgId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgWorkspaces/${orgId}`);
  }

  return { ...payload, createdAt: null, updatedAt: null };
}

export async function updateOrgWorkspaceBranding(
  orgId: string,
  fields: {
    name: string;
    tagline: string;
    brandColor: string;
    memberUids: string[];
  },
): Promise<void> {
  const cleanColor = /^#[0-9a-fA-F]{3,8}$/.test(fields.brandColor.trim())
    ? fields.brandColor.trim()
    : '#00a884';
  try {
    await updateDoc(doc(db, 'orgWorkspaces', orgId), {
      name: fields.name.trim().slice(0, 100) || 'Team Workspace',
      tagline: fields.tagline.trim().slice(0, 180),
      brandColor: cleanColor,
      memberUids: Array.from(new Set(fields.memberUids)).slice(0, 50),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgWorkspaces/${orgId}`);
  }
}

export async function updateChannelMonetization(
  channelId: string,
  fields: { isPaidChannel: boolean; subscriptionPriceUsd: number },
): Promise<void> {
  const price = fields.isPaidChannel
    ? Math.min(500, Math.max(0.5, Number(fields.subscriptionPriceUsd) || 2.99))
    : 0;
  try {
    await updateDoc(doc(db, 'channels', channelId), {
      isPaidChannel: Boolean(fields.isPaidChannel),
      subscriptionPriceUsd: price,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channelId}`);
  }
}

export async function updateChannelDetailsAndPricing(
  channelId: string,
  fields: {
    name: string;
    description: string;
    category: Channel['category'];
    isPaidChannel: boolean;
    subscriptionPriceUsd: number;
  },
): Promise<void> {
  const price = fields.isPaidChannel
    ? Math.min(500, Math.max(0.5, Number(fields.subscriptionPriceUsd) || 4.99))
    : 0;
  try {
    await updateDoc(doc(db, 'channels', channelId), {
      name: fields.name.trim().slice(0, 100) || 'Untitled Channel',
      description: fields.description.trim().slice(0, 300),
      category: fields.category,
      isPaidChannel: Boolean(fields.isPaidChannel),
      subscriptionPriceUsd: price,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `channels/${channelId}`);
  }
}

export function exportOrdersToCsv(orders: MonetizationOrder[]): string {
  const escapeCsv = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const header = [
    'Order ID',
    'Date',
    'Type',
    'Title',
    'Billing Cycle',
    'Buyer',
    'Seller',
    'Amount (USD)',
    'Platform Fee (USD)',
    'Net Seller (USD)',
    'Method',
    'Reference',
    'Status',
  ].join(',');
  const rows = orders.map((o) =>
    [
      o.orderId,
      o.createdAt ? new Date(o.createdAt.toMillis()).toISOString() : '',
      o.itemType,
      o.itemTitle,
      o.billingCycle,
      o.buyerName,
      o.sellerName,
      o.amountUsd.toFixed(2),
      o.platformFeeUsd.toFixed(2),
      o.netSellerUsd.toFixed(2),
      o.paymentMethod,
      o.gatewayRef,
      o.status,
    ]
      .map(escapeCsv)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

// ==================== ADMIN MONETIZATION OPERATIONS ====================

export async function saveMonetizationConfig(
  config: MonetizationConfig,
  actorUid: string,
  actorName: string,
): Promise<void> {
  const payload = {
    configId: 'global',
    proMonthlyUsd: Math.min(1000, Math.max(0, Number(config.proMonthlyUsd) || 0)),
    proYearlyUsd: Math.min(5000, Math.max(0, Number(config.proYearlyUsd) || 0)),
    businessMonthlyUsd: Math.min(2000, Math.max(0, Number(config.businessMonthlyUsd) || 0)),
    orgSeatMonthlyUsd: Math.min(500, Math.max(0, Number(config.orgSeatMonthlyUsd) || 0)),
    channelBoostDailyUsd: Math.min(1000, Math.max(0, Number(config.channelBoostDailyUsd) || 0)),
    platformFeePct: Math.min(50, Math.max(0, Number(config.platformFeePct) || 0)),
    transactionFeePct: Math.min(50, Math.max(0, Number(config.transactionFeePct) || 0)),
    freeMaxAttachmentMb: Math.min(5, Math.max(0.25, Number(config.freeMaxAttachmentMb) || 2)),
    proMaxAttachmentMb: Math.min(10, Math.max(1, Number(config.proMaxAttachmentMb) || 6)),
    freeMaxGroupMembers: Math.min(50, Math.max(2, Math.round(Number(config.freeMaxGroupMembers) || 25))),
    proMaxGroupMembers: Math.min(50, Math.max(2, Math.round(Number(config.proMaxGroupMembers) || 50))),
    sponsorBannerEnabled: Boolean(config.sponsorBannerEnabled),
    sponsorTitle: config.sponsorTitle.trim().slice(0, 100),
    sponsorBody: config.sponsorBody.trim().slice(0, 240),
    sponsorCtaLabel: config.sponsorCtaLabel.trim().slice(0, 40) || 'Learn More',
    sponsorChannelId: config.sponsorChannelId.trim().slice(0, 128),
    sponsorContactUid: config.sponsorContactUid.trim().slice(0, 128),
    upiId: config.upiId.trim().slice(0, 100),
    paymentGatewayLabel: config.paymentGatewayLabel.trim().slice(0, 80) || 'Stripe & UPI',
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'monetizationConfig', 'global'), payload);
    await writeAdminAuditLog({
      actorUid,
      actorName,
      action: 'Updated Monetization & Pricing',
      targetType: 'monetization',
      targetId: 'global',
      summary: `Pro $${payload.proMonthlyUsd}/mo · Business $${payload.businessMonthlyUsd}/mo · Fee ${payload.platformFeePct}% · Sponsor ${payload.sponsorBannerEnabled ? 'ON' : 'OFF'}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'monetizationConfig/global');
  }
}

export async function adminFetchMonetizationData(): Promise<{
  orders: MonetizationOrder[];
  entitlements: UserEntitlement[];
  orgs: OrgWorkspace[];
}> {
  try {
    const [ordersSnap, entSnap, orgsSnap] = await Promise.all([
      getDocs(query(collection(db, 'monetizationOrders'), orderBy('createdAt', 'desc'), limit(120))),
      getDocs(query(collection(db, 'userEntitlements'), limit(150))),
      getDocs(query(collection(db, 'orgWorkspaces'), limit(80))),
    ]);
    return {
      orders: ordersSnap.docs.map((d) => d.data() as MonetizationOrder),
      entitlements: entSnap.docs.map((d) => d.data() as UserEntitlement),
      orgs: orgsSnap.docs.map((d) => d.data() as OrgWorkspace),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'monetizationOrders');
  }
}

async function ensureEntitlementDoc(uid: string): Promise<UserEntitlement> {
  const ref = doc(db, 'userEntitlements', uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return { ...createEmptyEntitlement(uid), ...(snap.data() as Partial<UserEntitlement>), uid };
  }
  return createEmptyEntitlement(uid);
}

export async function adminApproveAndActivateOrder(
  order: MonetizationOrder,
  actorUid: string,
  actorName: string,
  adminNote = '',
): Promise<void> {
  try {
    const note = (adminNote || order.adminNote || 'Approved & activated').trim().slice(0, 300);
    await updateDoc(doc(db, 'monetizationOrders', order.orderId), {
      status: 'paid',
      adminNote: note,
      updatedAt: serverTimestamp(),
    });

    const durationMs =
      order.billingCycle === 'yearly'
        ? 365 * 24 * 60 * 60 * 1000
        : order.billingCycle === 'monthly'
          ? 30 * 24 * 60 * 60 * 1000
          : 0;

    if (order.itemType === 'pro_subscription' || order.itemType === 'business_plan') {
      const ent = await ensureEntitlementDoc(order.buyerUid);
      const nextTier: PlanTier =
        order.itemType === 'business_plan'
          ? 'business'
          : ent.planTier === 'enterprise' || ent.planTier === 'business'
            ? ent.planTier
            : 'pro';
      const baseExpiry = ent.proExpiresAtMs > Date.now() ? ent.proExpiresAtMs : Date.now();
      const nextExpiry = durationMs > 0 ? baseExpiry + durationMs : Date.now() + 30 * 24 * 60 * 60 * 1000;
      await setDoc(doc(db, 'userEntitlements', order.buyerUid), {
        ...ent,
        planTier: nextTier,
        verifiedBusiness: order.itemType === 'business_plan' ? true : ent.verifiedBusiness,
        proExpiresAtMs: nextExpiry,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
    } else if (order.itemType === 'sticker_pack') {
      const ent = await ensureEntitlementDoc(order.buyerUid);
      const nextPacks = Array.from(new Set([...(ent.unlockedStickerPacks || []), order.itemId])).slice(0, 20);
      await setDoc(doc(db, 'userEntitlements', order.buyerUid), {
        ...ent,
        unlockedStickerPacks: nextPacks,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
    } else if (order.itemType === 'channel_subscription') {
      const chRef = doc(db, 'channels', order.itemId);
      const chSnap = await getDoc(chRef);
      if (chSnap.exists()) {
        const ch = chSnap.data() as Channel;
        const nextPaid = Array.from(new Set([...(ch.paidSubscriberUids || []), order.buyerUid])).slice(0, 200);
        await updateDoc(chRef, {
          paidSubscriberUids: nextPaid,
          updatedAt: serverTimestamp(),
        });
      }
    } else if (order.itemType === 'channel_boost') {
      const chRef = doc(db, 'channels', order.itemId);
      const chSnap = await getDoc(chRef);
      if (chSnap.exists()) {
        const ch = chSnap.data() as Channel;
        const baseUntil = (ch.promotedUntilMs || 0) > Date.now() ? ch.promotedUntilMs || Date.now() : Date.now();
        await updateDoc(chRef, {
          isPromoted: true,
          promotedUntilMs: baseUntil + 7 * 24 * 60 * 60 * 1000,
          updatedAt: serverTimestamp(),
        });
      }
    } else if (order.itemType === 'org_license') {
      const orgRef = doc(db, 'orgWorkspaces', order.itemId);
      const orgSnap = await getDoc(orgRef);
      if (orgSnap.exists()) {
        await updateDoc(orgRef, {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }
      const ent = await ensureEntitlementDoc(order.buyerUid);
      await setDoc(doc(db, 'userEntitlements', order.buyerUid), {
        ...ent,
        planTier: 'enterprise',
        verifiedBusiness: true,
        orgId: order.itemId,
        proExpiresAtMs: Date.now() + 30 * 24 * 60 * 60 * 1000,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
    }

    await writeAdminAuditLog({
      actorUid,
      actorName,
      action: 'Approved & Activated Order',
      targetType: 'monetization',
      targetId: order.orderId,
      summary: `Activated ${order.itemType} (${order.itemTitle}) for ${order.buyerName} · $${order.amountUsd.toFixed(2)}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `monetizationOrders/${order.orderId}`);
  }
}

export async function adminUpdateOrderStatus(
  orderId: string,
  status: OrderStatus,
  adminNote: string,
  actorUid: string,
  actorName: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'monetizationOrders', orderId), {
      status,
      adminNote: adminNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid,
      actorName,
      action: `Marked Order ${status}`,
      targetType: 'monetization',
      targetId: orderId,
      summary: `Order ${orderId} set to ${status}${adminNote ? ` (${adminNote.slice(0, 80)})` : ''}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `monetizationOrders/${orderId}`);
  }
}

export async function adminUpdateUserEntitlement(params: {
  targetUid: string;
  targetName: string;
  planTier: PlanTier;
  verifiedBusiness: boolean;
  proDays: number;
  maxAttachmentMbOverride: number;
  orgId?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    const existing = await ensureEntitlementDoc(params.targetUid);
    const proExpiresAtMs =
      params.planTier === 'free'
        ? 0
        : Date.now() + Math.max(1, params.proDays || 30) * 24 * 60 * 60 * 1000;
    await setDoc(doc(db, 'userEntitlements', params.targetUid), {
      ...existing,
      planTier: params.planTier,
      verifiedBusiness: params.verifiedBusiness,
      proExpiresAtMs,
      maxAttachmentMbOverride: Math.min(10, Math.max(0, Number(params.maxAttachmentMbOverride) || 0)),
      orgId: params.orgId !== undefined ? params.orgId.slice(0, 128) : existing.orgId,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Updated User Plan & Badge',
      targetType: 'monetization',
      targetId: params.targetUid,
      summary: `${params.targetName} -> ${params.planTier.toUpperCase()}, verifiedBusiness=${params.verifiedBusiness ? 'YES' : 'NO'}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userEntitlements/${params.targetUid}`);
  }
}

export async function adminUpdateOrgWorkspace(params: {
  orgId: string;
  status: OrgWorkspace['status'];
  seatsPurchased: number;
  seatPriceUsd: number;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'orgWorkspaces', params.orgId), {
      status: params.status,
      seatsPurchased: Math.min(500, Math.max(1, Math.round(params.seatsPurchased) || 5)),
      seatPriceUsd: Math.min(500, Math.max(0, Number(params.seatPriceUsd) || 8)),
      updatedAt: serverTimestamp(),
    });
    await writeAdminAuditLog({
      actorUid: params.actorUid,
      actorName: params.actorName,
      action: 'Updated Team Workspace',
      targetType: 'org',
      targetId: params.orgId,
      summary: `Workspace ${params.orgId} status=${params.status}, seats=${params.seatsPurchased}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgWorkspaces/${params.orgId}`);
  }
}
