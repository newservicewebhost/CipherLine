import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  Check,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Download,
  ExternalLink,
  Link2,
  Megaphone,
  MessageSquareText,
  Package,
  Pencil,
  Plus,
  Receipt,
  Sparkles,
  Store,
  Tag,
  Trash2,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  createOrderAndMaybeCheckout,
  createOrgWorkspace,
  exportOrdersToCsv,
  getEffectiveMaxAttachmentMb,
  getEffectiveMaxGroupMembers,
  getEffectivePlanTier,
  isStickerPackUnlocked,
  sanitizeSafePaymentUrl,
  saveBusinessAutomation,
  saveBusinessCatalog,
  saveBusinessProfile,
  saveCreatorProfile,
  sellerConfirmChatPayment,
  startStripeCheckoutForExistingOrder,
  submitOrderPaymentProof,
  updateChannelDetailsAndPricing,
  updateOrgWorkspaceBranding,
} from '../lib/monetizationService';
import {
  BUSINESS_CRM_LABELS,
  BUSINESS_QUICK_REPLY_PACK,
  loadLocalQuickReplies,
  saveLocalQuickReplies,
} from '../lib/quickReplies';
import type {
  AwayScheduleMode,
  BusinessCatalogItem,
  Channel,
  DirectoryUser,
  InboxItem,
  MonetizationConfig,
  MonetizationOrder,
  OrderPaymentMethod,
  OrgWorkspace,
  PlatformConfig,
  QuickReplyItem,
  UserEntitlement,
  UserPreferences,
} from '../lib/types';
import { STICKER_CATALOG, STICKER_PACKS, StickerGraphic } from './StickerGraphic';

export type MonetizationModalTab =
  | 'plans'
  | 'business'
  | 'stickers'
  | 'channels'
  | 'workspaces';

type BusinessSubTab = 'profile' | 'catalog' | 'automation' | 'crm';

interface MonetizationModalProps {
  open: boolean;
  initialTab?: MonetizationModalTab;
  initialBusinessSubTab?: BusinessSubTab;
  onClose: () => void;
  currentUser: DirectoryUser;
  isAdmin: boolean;
  platformConfig: PlatformConfig;
  monetizationConfig: MonetizationConfig;
  entitlement: UserEntitlement | null;
  orders: MonetizationOrder[];
  channels: Channel[];
  orgs: OrgWorkspace[];
  stripeConfigured: boolean;
  inbox?: InboxItem[];
  customLists?: string[];
  userPrefs?: UserPreferences;
  onSavePreferences?: (next: UserPreferences) => Promise<void>;
  onUpdateCustomLists?: (lists: string[]) => Promise<void>;
  onOpenChannelStudio?: () => void;
  onNotify: (msg: string) => void;
}

const BUSINESS_CATEGORIES = [
  'Consulting',
  'E-Commerce & Retail',
  'Creative Studio',
  'SaaS & Tech',
  'Education & Coaching',
  'Health & Wellness',
  'Local Services',
];

const HOURS_PRESETS = [
  'Mon–Fri · 9 AM – 6 PM',
  'Mon–Sat · 10 AM – 8 PM',
  'Daily · 24/7 Digital',
];

const CHANNEL_CATEGORIES: { id: Channel['category']; label: string }[] = [
  { id: 'news', label: 'News' },
  { id: 'tech', label: 'Tech' },
  { id: 'sports', label: 'Sports' },
  { id: 'lifestyle', label: 'Lifestyle' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'community', label: 'Community' },
];

export function MonetizationModal({
  open,
  initialTab = 'plans',
  initialBusinessSubTab = 'profile',
  onClose,
  currentUser,
  isAdmin,
  platformConfig,
  monetizationConfig,
  entitlement,
  orders,
  channels,
  orgs,
  stripeConfigured,
  inbox = [],
  customLists = [],
  userPrefs,
  onSavePreferences,
  onUpdateCustomLists,
  onOpenChannelStudio,
  onNotify,
}: MonetizationModalProps) {
  const [tab, setTab] = useState<MonetizationModalTab>(initialTab);
  const [bizSubTab, setBizSubTab] = useState<BusinessSubTab>(initialBusinessSubTab);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [busyId, setBusyId] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedBizLink, setCopiedBizLink] = useState(false);

  // Proof reference input per orderId
  const [proofInputs, setProofInputs] = useState<Record<string, string>>({});
  const [orderFilter, setOrderFilter] = useState<'all' | 'purchases' | 'sales'>('all');

  // Business storefront state
  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState('');
  const [bizEmail, setBizEmail] = useState('');
  const [bizDesc, setBizDesc] = useState('');
  const [bizAddress, setBizAddress] = useState('');
  const [bizHours, setBizHours] = useState('');
  const [bizWebsite, setBizWebsite] = useState('');
  const [bizCatalog, setBizCatalog] = useState('');
  const [bizRate, setBizRate] = useState('25');
  const [bizPayoutUpi, setBizPayoutUpi] = useState('');
  const [savingBiz, setSavingBiz] = useState(false);

  // Structured Catalog state
  const [catalogItems, setCatalogItems] = useState<BusinessCatalogItem[]>([]);
  const [editingCatalogId, setEditingCatalogId] = useState<string | null>(null);
  const [catTitle, setCatTitle] = useState('');
  const [catPrice, setCatPrice] = useState('25');
  const [catCategory, setCatCategory] = useState('Service');
  const [catDesc, setCatDesc] = useState('');
  const [savingCatalog, setSavingCatalog] = useState(false);

  // Automation state (Greeting + Away + Quick Replies)
  const [greetingEnabled, setGreetingEnabled] = useState(false);
  const [greetingText, setGreetingText] = useState(
    'Thanks for messaging us on CipherLine! Share what you need and we will respond right away.',
  );
  const [awayEnabled, setAwayEnabled] = useState(false);
  const [awayText, setAwayText] = useState(
    'We are currently away or assisting other clients. Leave a message and we will reply as soon as we return.',
  );
  const [awaySchedule, setAwaySchedule] = useState<AwayScheduleMode>('outside_hours');
  const [savingAuto, setSavingAuto] = useState(false);

  const [quickReplies, setQuickReplies] = useState<QuickReplyItem[]>(() =>
    loadLocalQuickReplies(),
  );
  const [qrShortcut, setQrShortcut] = useState('');
  const [qrText, setQrText] = useState('');
  const [savingQr, setSavingQr] = useState(false);

  // CRM Custom Lists state
  const [newLabelName, setNewLabelName] = useState('');
  const [savingLabels, setSavingLabels] = useState(false);

  // Creator Studio state
  const [creatorBio, setCreatorBio] = useState('');
  const [creatorCallRate, setCreatorCallRate] = useState('35');
  const [creatorPayoutUpi, setCreatorPayoutUpi] = useState('');
  const [savingCreator, setSavingCreator] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [editChName, setEditChName] = useState('');
  const [editChDesc, setEditChDesc] = useState('');
  const [editChCat, setEditChCat] = useState<Channel['category']>('community');
  const [editChPaid, setEditChPaid] = useState(false);
  const [editChPrice, setEditChPrice] = useState('4.99');

  // Workspace create & edit state
  const [orgName, setOrgName] = useState('');
  const [orgTagline, setOrgTagline] = useState('');
  const [orgColor, setOrgColor] = useState('#00a884');
  const [orgSeats, setOrgSeats] = useState('5');
  const [memberUidInput, setMemberUidInput] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setBizSubTab(initialBusinessSubTab);
    }
  }, [open, initialTab, initialBusinessSubTab]);

  useEffect(() => {
    if (!entitlement) return;
    setBizName(entitlement.businessName || '');
    setBizCategory(entitlement.businessCategory || '');
    setBizEmail(entitlement.businessEmail || '');
    setBizDesc(entitlement.businessDescription || '');
    setBizAddress(entitlement.businessAddress || '');
    setBizHours(entitlement.businessHours || '');
    setBizWebsite(entitlement.businessWebsite || '');
    setBizCatalog(entitlement.businessCatalogSummary || '');
    setBizRate(entitlement.bookingRateUsd > 0 ? String(entitlement.bookingRateUsd) : '25');
    setBizPayoutUpi(entitlement.payoutUpi || '');
    setCatalogItems(entitlement.businessCatalogItems || []);
    setGreetingEnabled(Boolean(entitlement.greetingEnabled));
    if (entitlement.greetingText) setGreetingText(entitlement.greetingText);
    setAwayEnabled(Boolean(entitlement.awayEnabled));
    if (entitlement.awayText) setAwayText(entitlement.awayText);
    setAwaySchedule(entitlement.awaySchedule || 'outside_hours');
    setCreatorBio(entitlement.creatorBio || '');
    setCreatorCallRate(
      entitlement.creatorPaidCallRateUsd && entitlement.creatorPaidCallRateUsd > 0
        ? String(entitlement.creatorPaidCallRateUsd)
        : '35',
    );
    setCreatorPayoutUpi(entitlement.payoutUpi || '');
  }, [entitlement]);

  useEffect(() => {
    if (userPrefs?.quickReplies && userPrefs.quickReplies.length > 0) {
      setQuickReplies(userPrefs.quickReplies);
      saveLocalQuickReplies(userPrefs.quickReplies);
    }
  }, [userPrefs?.quickReplies]);

  const effectiveTier = getEffectivePlanTier(entitlement, isAdmin);
  const effectiveMaxMb = getEffectiveMaxAttachmentMb(
    platformConfig,
    monetizationConfig,
    entitlement,
    isAdmin,
  );
  const effectiveMaxGroup = getEffectiveMaxGroupMembers(
    platformConfig,
    monetizationConfig,
    entitlement,
    isAdmin,
  );

  const myOwnedChannels = useMemo(
    () => channels.filter((c) => c.createdBy === currentUser.uid),
    [channels, currentUser.uid],
  );

  const premiumPacks = useMemo(() => STICKER_PACKS.filter((p) => p.isPremium), []);

  const creatorMetrics = useMemo(() => {
    const sellerOrders = orders.filter((o) => o.sellerUid === currentUser.uid);
    const paidSellerOrders = sellerOrders.filter((o) => o.status === 'paid');
    const grossRevenue = paidSellerOrders.reduce((acc, o) => acc + o.amountUsd, 0);
    const netEarnings = paidSellerOrders.reduce((acc, o) => acc + o.netSellerUsd, 0);
    const totalFollowers = myOwnedChannels.reduce((acc, c) => acc + (c.followerCount || 0), 0);
    const totalPaidSubs = myOwnedChannels.reduce(
      (acc, c) => acc + (c.paidSubscriberUids?.length || 0),
      0,
    );
    return {
      grossRevenue,
      netEarnings,
      paidCount: paidSellerOrders.length,
      pendingCount: sellerOrders.filter(
        (o) => o.status === 'pending' || o.status === 'awaiting_review',
      ).length,
      totalFollowers,
      totalPaidSubs,
    };
  }, [orders, currentUser.uid, myOwnedChannels]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'purchases') {
      return orders.filter((o) => o.buyerUid === currentUser.uid);
    }
    if (orderFilter === 'sales') {
      return orders.filter((o) => o.sellerUid === currentUser.uid);
    }
    return orders;
  }, [orders, orderFilter, currentUser.uid]);

  if (!open) return null;

  const preferredMethod: OrderPaymentMethod = stripeConfigured
    ? 'stripe'
    : monetizationConfig.upiId
      ? 'upi'
      : 'manual';

  const businessShortLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?chat=${encodeURIComponent(`@${currentUser.handle}`)}`
      : `https://cipherline.app/?chat=${encodeURIComponent(`@${currentUser.handle}`)}`;

  const startPurchase = async (params: {
    key: string;
    itemType: MonetizationOrder['itemType'];
    itemId: string;
    itemTitle: string;
    cycle: 'one_time' | 'monthly' | 'yearly';
    amountUsd: number;
    sellerUid?: string;
    sellerName?: string;
    feePct?: number;
  }) => {
    setBusyId(params.key);
    try {
      const result = await createOrderAndMaybeCheckout({
        buyerUid: currentUser.uid,
        buyerName: currentUser.displayName,
        sellerUid: params.sellerUid || 'platform',
        sellerName: params.sellerName || 'CipherLine Platform',
        itemType: params.itemType,
        itemId: params.itemId,
        itemTitle: params.itemTitle,
        billingCycle: params.cycle,
        amountUsd: params.amountUsd,
        feePct: params.feePct ?? 0,
        paymentMethod: preferredMethod,
      });

      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      onNotify(
        `Order ${result.order.orderId} created. Submit your payment reference below for activation.`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to start checkout.');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBiz(true);
    try {
      await saveBusinessProfile(currentUser.uid, {
        businessName: bizName,
        businessCategory: bizCategory,
        businessEmail: bizEmail,
        businessDescription: bizDesc,
        businessAddress: bizAddress,
        businessHours: bizHours,
        businessWebsite: bizWebsite,
        businessCatalogSummary: bizCatalog,
        bookingRateUsd: Number(bizRate) || 0,
        payoutUpi: bizPayoutUpi,
      });
      onNotify('Business storefront updated and synced to your profile.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update business profile.');
    } finally {
      setSavingBiz(false);
    }
  };

  const handleSaveCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catTitle.trim() || savingCatalog) return;
    setSavingCatalog(true);
    try {
      const priceVal = Math.max(0, Number(catPrice) || 0);
      const nextItems = editingCatalogId
        ? catalogItems.map((item) =>
            item.id === editingCatalogId
              ? {
                  ...item,
                  title: catTitle.trim(),
                  priceUsd: priceVal,
                  category: catCategory.trim() || 'Service',
                  description: catDesc.trim(),
                }
              : item,
          )
        : [
            ...catalogItems,
            {
              id: `cat_${Date.now().toString(36)}`,
              title: catTitle.trim(),
              priceUsd: priceVal,
              category: catCategory.trim() || 'Service',
              description: catDesc.trim(),
              inStock: true,
            },
          ];
      const saved = await saveBusinessCatalog(currentUser.uid, nextItems);
      setCatalogItems(saved);
      setEditingCatalogId(null);
      setCatTitle('');
      setCatPrice('25');
      setCatDesc('');
      onNotify('Catalog saved to your Business Storefront.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update catalog item.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleToggleCatalogStock = async (itemId: string) => {
    if (savingCatalog) return;
    setSavingCatalog(true);
    try {
      const next = catalogItems.map((i) => (i.id === itemId ? { ...i, inStock: !i.inStock } : i));
      const saved = await saveBusinessCatalog(currentUser.uid, next);
      setCatalogItems(saved);
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleDeleteCatalogItem = async (itemId: string) => {
    if (savingCatalog) return;
    setSavingCatalog(true);
    try {
      const next = catalogItems.filter((i) => i.id !== itemId);
      const saved = await saveBusinessCatalog(currentUser.uid, next);
      setCatalogItems(saved);
      if (editingCatalogId === itemId) {
        setEditingCatalogId(null);
        setCatTitle('');
      }
      onNotify('Catalog item removed.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleSaveAutomation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAuto(true);
    try {
      await saveBusinessAutomation(currentUser.uid, {
        greetingEnabled,
        greetingText,
        awayEnabled,
        awayText,
        awaySchedule,
      });
      onNotify('Greeting & Away message automation updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save automation settings.');
    } finally {
      setSavingAuto(false);
    }
  };

  const persistSyncedQuickReplies = async (nextList: QuickReplyItem[]) => {
    const cleaned = saveLocalQuickReplies(nextList);
    setQuickReplies(cleaned);
    if (onSavePreferences && userPrefs) {
      setSavingQr(true);
      try {
        await onSavePreferences({
          ...userPrefs,
          quickReplies: cleaned,
        });
      } finally {
        setSavingQr(false);
      }
    }
  };

  const handleAddQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanShortcut = qrShortcut.trim().replace(/^\/+/, '').replace(/\s+/g, '').slice(0, 24);
    const cleanText = qrText.trim().slice(0, 300);
    if (!cleanShortcut || !cleanText) return;
    const next = [
      ...quickReplies.filter((q) => q.shortcut.toLowerCase() !== cleanShortcut.toLowerCase()),
      { shortcut: cleanShortcut, text: cleanText },
    ].slice(0, 20);
    await persistSyncedQuickReplies(next);
    setQrShortcut('');
    setQrText('');
    onNotify(`Quick reply /${cleanShortcut} saved.`);
  };

  const handleInstallBusinessQuickReplies = async () => {
    const existingKeys = new Set(quickReplies.map((q) => q.shortcut.toLowerCase()));
    const merged = [
      ...quickReplies,
      ...BUSINESS_QUICK_REPLY_PACK.filter((q) => !existingKeys.has(q.shortcut.toLowerCase())),
    ].slice(0, 20);
    await persistSyncedQuickReplies(merged);
    onNotify('Business quick reply shortcuts installed.');
  };

  const handleInstallCrmPresetLabels = async () => {
    if (!onUpdateCustomLists || savingLabels) return;
    setSavingLabels(true);
    try {
      const merged = Array.from(new Set([...customLists, ...BUSINESS_CRM_LABELS])).slice(0, 12);
      await onUpdateCustomLists(merged);
      onNotify('WhatsApp Business CRM labels added to your Chat List filters.');
    } finally {
      setSavingLabels(false);
    }
  };

  const handleAddCrmLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabelName.trim().slice(0, 32);
    if (!trimmed || !onUpdateCustomLists || savingLabels) return;
    if (customLists.some((l) => l.toLowerCase() === trimmed.toLowerCase())) {
      onNotify('That label already exists.');
      return;
    }
    setSavingLabels(true);
    try {
      await onUpdateCustomLists([...customLists, trimmed].slice(0, 12));
      setNewLabelName('');
      onNotify(`Added label "${trimmed}".`);
    } finally {
      setSavingLabels(false);
    }
  };

  const handleSaveCreatorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreator(true);
    try {
      await saveCreatorProfile(currentUser.uid, {
        creatorBio,
        creatorPaidCallRateUsd: Number(creatorCallRate) || 0,
        payoutUpi: creatorPayoutUpi,
      });
      onNotify('Creator Studio profile & paid call rate saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save creator profile.');
    } finally {
      setSavingCreator(false);
    }
  };

  const handleSaveEditedChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChannelId || !editChName.trim()) return;
    setBusyId(`ch_edit_${editingChannelId}`);
    try {
      await updateChannelDetailsAndPricing(editingChannelId, {
        name: editChName,
        description: editChDesc,
        category: editChCat,
        isPaidChannel: editChPaid,
        subscriptionPriceUsd: Number(editChPrice) || 4.99,
      });
      setEditingChannelId(null);
      onNotify('Channel details & monetization pricing updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update channel settings.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim()) return;
    setBusyId('create_org');
    try {
      const seats = Math.min(500, Math.max(1, Math.round(Number(orgSeats) || 5)));
      const created = await createOrgWorkspace({
        ownerUid: currentUser.uid,
        ownerName: currentUser.displayName,
        name: orgName,
        tagline: orgTagline,
        brandColor: orgColor,
        seatsPurchased: seats,
        seatPriceUsd: monetizationConfig.orgSeatMonthlyUsd,
      });
      setOrgName('');
      setOrgTagline('');
      onNotify(`Workspace "${created.name}" created in trial mode. Activate seats below.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create team workspace.');
    } finally {
      setBusyId('');
    }
  };

  const handleSubmitProof = async (order: MonetizationOrder) => {
    const ref = (proofInputs[order.orderId] || '').trim();
    if (!ref) return;
    setBusyId(`proof_${order.orderId}`);
    try {
      await submitOrderPaymentProof(
        order.orderId,
        monetizationConfig.upiId ? 'upi' : 'manual',
        ref,
      );
      setProofInputs((prev) => ({ ...prev, [order.orderId]: '' }));
      onNotify('Payment reference submitted for verification.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit payment reference.');
    } finally {
      setBusyId('');
    }
  };

  const handlePayWithStripe = async (order: MonetizationOrder) => {
    setBusyId(`stripe_${order.orderId}`);
    try {
      const res = await startStripeCheckoutForExistingOrder(order);
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      } else {
        onNotify(
          'Stripe Checkout is not configured yet. Submit your UPI / transfer reference instead.',
        );
      }
    } finally {
      setBusyId('');
    }
  };

  const handleExportCsv = () => {
    const csv = exportOrdersToCsv(filteredOrders);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cipherline-ledger-${currentUser.handle}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('Orders & payouts CSV exported.');
  };

  const navTabs: { id: MonetizationModalTab; label: string; icon: typeof Crown }[] = [
    { id: 'plans', label: 'Pro & Plans', icon: Crown },
    { id: 'business', label: 'Business Tools', icon: Store },
    { id: 'channels', label: 'Creator Studio', icon: Megaphone },
    { id: 'stickers', label: 'Sticker Store', icon: Sparkles },
    { id: 'workspaces', label: 'Team Workspaces', icon: Building2 },
  ];

  const proPrice =
    billingCycle === 'yearly'
      ? monetizationConfig.proYearlyUsd
      : monetizationConfig.proMonthlyUsd;
  const bizPrice =
    billingCycle === 'yearly'
      ? Number((monetizationConfig.businessMonthlyUsd * 10).toFixed(2))
      : monetizationConfig.businessMonthlyUsd;

  const unlockedStickersCount =
    effectiveTier === 'business' || effectiveTier === 'enterprise'
      ? STICKER_PACKS.length
      : 3 + (entitlement?.unlockedStickerPacks?.length || 0);

  const daysRemaining =
    entitlement?.proExpiresAtMs && entitlement.proExpiresAtMs > Date.now()
      ? Math.max(1, Math.ceil((entitlement.proExpiresAtMs - Date.now()) / (24 * 60 * 60 * 1000)))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="CipherLine Pro, Business & Creator Suite"
    >
      <div className="w-full max-w-5xl max-h-[92dvh] cl-surface border cl-border rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b cl-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center shrink-0">
              <Store className="w-5 h-5 cl-accent-text" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold cl-text truncate">
                  CipherLine Pro, Business &amp; Creator Suite
                </h2>
                {entitlement?.verifiedBusiness && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold cl-accent-text">
                    <BadgeCheck className="w-4 h-4" />
                    <span>Verified Business</span>
                  </span>
                )}
              </div>
              <p className="text-xs cl-text-muted truncate font-mono tabular-nums">
                Tier: {effectiveTier.toUpperCase()} · {effectiveMaxMb} MB files ·{' '}
                {effectiveMaxGroup} members/group ·{' '}
                {stripeConfigured ? 'Stripe Live' : monetizationConfig.paymentGatewayLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl cl-surface-2 border cl-border flex items-center justify-center cl-text-muted hover:cl-text shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Strip */}
        <div className="px-4 sm:px-6 py-2.5 border-b cl-border flex items-center gap-2 overflow-x-auto no-scrollbar cl-surface-2">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'cl-accent-bg shadow-sm'
                    : 'cl-surface border cl-border cl-text-muted hover:cl-text'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* TAB 1: PRO & PLANS */}
          {tab === 'plans' && (
            <div className="space-y-6">
              {/* Live Entitlement & Quota Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Active Plan</p>
                  <p className="text-sm font-bold cl-text font-mono tabular-nums mt-0.5 uppercase">
                    {effectiveTier}
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums mt-0.5">
                    {isAdmin
                      ? 'Admin lifetime'
                      : daysRemaining > 0
                        ? `${daysRemaining}d remaining`
                        : 'Standard access'}
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Max Encrypted Upload</p>
                  <p className="text-sm font-bold cl-text font-mono tabular-nums mt-0.5">
                    {effectiveMaxMb} MB
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums mt-0.5">
                    Pro limit: {monetizationConfig.proMaxAttachmentMb} MB
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Group Member Cap</p>
                  <p className="text-sm font-bold cl-text font-mono tabular-nums mt-0.5">
                    {effectiveMaxGroup} seats
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums mt-0.5">
                    Pro limit: {monetizationConfig.proMaxGroupMembers} seats
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Sticker Packs</p>
                  <p className="text-sm font-bold cl-text font-mono tabular-nums mt-0.5">
                    {unlockedStickersCount}/{STICKER_PACKS.length}
                  </p>
                  <p className="text-[11px] cl-text-subtle mt-0.5">
                    {effectiveTier === 'business' || effectiveTier === 'enterprise'
                      ? 'All packs unlocked'
                      : 'Upgrade for all'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold cl-text">Choose Your CipherLine Plan</h3>
                  <p className="text-xs cl-text-muted">
                    Compare Personal Free, CipherLine Pro, and Business &amp; Creator capabilities.
                  </p>
                </div>
                <div className="inline-flex items-center p-1 rounded-xl cl-surface-2 border cl-border">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      billingCycle === 'monthly' ? 'cl-accent-bg' : 'cl-text-muted'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('yearly')}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      billingCycle === 'yearly' ? 'cl-accent-bg' : 'cl-text-muted'
                    }`}
                  >
                    Yearly · Save 17%
                  </button>
                </div>
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                {/* Free Tier */}
                <div className="rounded-2xl border cl-border cl-surface-2 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold cl-text">Personal Free</span>
                      {effectiveTier === 'free' && (
                        <span className="text-[11px] font-semibold cl-accent-text">Active</span>
                      )}
                    </div>
                    <p className="text-xs cl-text-muted">For everyday private messaging</p>
                    <div className="font-mono tabular-nums">
                      <span className="text-3xl font-bold cl-text">$0</span>
                      <span className="text-xs cl-text-muted ml-1">/forever</span>
                    </div>
                    <ul className="space-y-2 text-xs cl-text-muted pt-1">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Unlimited E2EE chats, voice &amp; video calls</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Up to {monetizationConfig.freeMaxAttachmentMb} MB file sharing
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Up to {monetizationConfig.freeMaxGroupMembers} members per group
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Statuses, Communities &amp; Basic Stickers</span>
                      </li>
                    </ul>
                  </div>
                  <div className="text-xs cl-text-subtle">Included on every account</div>
                </div>

                {/* Pro Tier */}
                <div className="rounded-2xl border border-emerald-500/60 bg-emerald-500/5 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold cl-text flex items-center gap-1.5">
                        <Crown className="w-4 h-4 text-emerald-500" />
                        CipherLine Pro
                      </span>
                      {effectiveTier === 'pro' && (
                        <span className="text-[11px] font-semibold text-emerald-500">Active</span>
                      )}
                    </div>
                    <p className="text-xs cl-text-muted">For power users &amp; multi-device teams</p>
                    <div className="font-mono tabular-nums">
                      <span className="text-3xl font-bold cl-text">${proPrice.toFixed(2)}</span>
                      <span className="text-xs cl-text-muted ml-1">
                        /{billingCycle === 'yearly' ? 'year' : 'month'}
                      </span>
                    </div>
                    <ul className="space-y-2 text-xs cl-text-muted pt-1">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Up to {monetizationConfig.proMaxAttachmentMb} MB encrypted files
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="font-mono tabular-nums">
                          Up to {monetizationConfig.proMaxGroupMembers} group members
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Priority TURN relay &amp; IP call privacy</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Pro Crown badge flair &amp; synced /quick replies</span>
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === 'plan_pro'}
                    onClick={() =>
                      void startPurchase({
                        key: 'plan_pro',
                        itemType: 'pro_subscription',
                        itemId: `pro_${billingCycle}`,
                        itemTitle: `CipherLine Pro (${billingCycle})`,
                        cycle: billingCycle,
                        amountUsd: proPrice,
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {busyId === 'plan_pro' ? 'Preparing Checkout...' : 'Upgrade to Pro'}
                  </button>
                </div>

                {/* Business & Creator Tier */}
                <div className="rounded-2xl border cl-border cl-surface-2 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold cl-text flex items-center gap-1.5">
                        <Briefcase className="w-4 h-4 text-sky-500" />
                        Business &amp; Creator
                      </span>
                      {(effectiveTier === 'business' || effectiveTier === 'enterprise') && (
                        <span className="text-[11px] font-semibold text-sky-500">Active</span>
                      )}
                    </div>
                    <p className="text-xs cl-text-muted">For merchants, agencies &amp; creators</p>
                    <div className="font-mono tabular-nums">
                      <span className="text-3xl font-bold cl-text">${bizPrice.toFixed(2)}</span>
                      <span className="text-xs cl-text-muted ml-1">
                        /{billingCycle === 'yearly' ? 'year' : 'month'}
                      </span>
                    </div>
                    <ul className="space-y-2 text-xs cl-text-muted pt-1">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Verified Business badge + 12-item Catalog</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Auto Greeting, Away Messages &amp; CRM Labels</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>Paid VIP Channels, Paid Calls &amp; In-Chat Invoices</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>All premium sticker packs + Pro quotas included</span>
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === 'plan_biz'}
                    onClick={() =>
                      void startPurchase({
                        key: 'plan_biz',
                        itemType: 'business_plan',
                        itemId: `business_${billingCycle}`,
                        itemTitle: `CipherLine Business (${billingCycle})`,
                        cycle: billingCycle,
                        amountUsd: bizPrice,
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl cl-surface border cl-border hover:opacity-85 cl-text text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                  >
                    <BadgeCheck className="w-3.5 h-3.5 text-sky-500" />
                    {busyId === 'plan_biz' ? 'Preparing Checkout...' : 'Activate Business'}
                  </button>
                </div>
              </div>

              {/* Comparison Matrix */}
              <div className="rounded-2xl border cl-border overflow-hidden">
                <div className="px-4 py-3 cl-surface-2 border-b cl-border flex items-center justify-between">
                  <h4 className="text-xs font-bold cl-text">Plan Comparison Matrix</h4>
                  <span className="text-[11px] cl-text-muted">Instant activation on approval</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="cl-surface-2 border-b cl-border cl-text-muted">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Capability</th>
                        <th className="py-2.5 px-4 font-semibold">Free</th>
                        <th className="py-2.5 px-4 font-semibold">Pro</th>
                        <th className="py-2.5 px-4 font-semibold">Business</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y cl-border">
                      <tr>
                        <td className="py-2.5 px-4 cl-text font-medium">Encrypted File Cap</td>
                        <td className="py-2.5 px-4 cl-text-muted font-mono tabular-nums">
                          {monetizationConfig.freeMaxAttachmentMb} MB
                        </td>
                        <td className="py-2.5 px-4 cl-text font-mono tabular-nums">
                          {monetizationConfig.proMaxAttachmentMb} MB
                        </td>
                        <td className="py-2.5 px-4 cl-accent-text font-mono tabular-nums font-semibold">
                          {monetizationConfig.proMaxAttachmentMb} MB
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 cl-text font-medium">Group Chat Limit</td>
                        <td className="py-2.5 px-4 cl-text-muted font-mono tabular-nums">
                          {monetizationConfig.freeMaxGroupMembers} members
                        </td>
                        <td className="py-2.5 px-4 cl-text font-mono tabular-nums">
                          {monetizationConfig.proMaxGroupMembers} members
                        </td>
                        <td className="py-2.5 px-4 cl-accent-text font-mono tabular-nums font-semibold">
                          {monetizationConfig.proMaxGroupMembers} members
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 cl-text font-medium">Verified Business Badge</td>
                        <td className="py-2.5 px-4 cl-text-subtle">No</td>
                        <td className="py-2.5 px-4 cl-text-subtle">Optional</td>
                        <td className="py-2.5 px-4 cl-accent-text font-semibold">Included</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 cl-text font-medium">
                          Catalog, Greeting &amp; Away Bot
                        </td>
                        <td className="py-2.5 px-4 cl-text-subtle">Up to 12 items</td>
                        <td className="py-2.5 px-4 cl-text">Included</td>
                        <td className="py-2.5 px-4 cl-accent-text font-semibold">
                          Included + Verified
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 cl-text font-medium">Premium Sticker Packs</td>
                        <td className="py-2.5 px-4 cl-text-muted font-mono tabular-nums">3 Free</td>
                        <td className="py-2.5 px-4 cl-text">Per-pack unlock</td>
                        <td className="py-2.5 px-4 cl-accent-text font-semibold">All Unlocked</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {monetizationConfig.upiId && (
                <div className="rounded-2xl border cl-border cl-surface-2 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold cl-text">Direct UPI / Bank Handle</div>
                    <div className="text-xs cl-text-muted font-mono mt-0.5">
                      {monetizationConfig.upiId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(monetizationConfig.upiId);
                      setCopiedUpi(true);
                      setTimeout(() => setCopiedUpi(false), 1800);
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl cl-surface border cl-border text-xs font-semibold cl-text flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedUpi ? 'Copied UPI ID' : 'Copy UPI ID'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: WHATSAPP BUSINESS TOOLS SUITE */}
          {tab === 'business' && (
            <div className="space-y-5">
              {/* Sub-navigation bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b cl-border">
                <div className="flex items-center gap-1.5 p-1 rounded-xl cl-surface-2 border cl-border overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'profile', label: 'Storefront Profile', icon: Store },
                      {
                        id: 'catalog',
                        label: `Catalog (${catalogItems.length})`,
                        icon: Package,
                      },
                      { id: 'automation', label: 'Messaging Tools', icon: Zap },
                      {
                        id: 'crm',
                        label: `CRM Labels (${customLists.length})`,
                        icon: Tag,
                      },
                    ] as const
                  ).map((sub) => {
                    const SubIcon = sub.icon;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setBizSubTab(sub.id)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                          bizSubTab === sub.id ? 'cl-accent-bg shadow-xs' : 'cl-text-muted hover:cl-text'
                        }`}
                      >
                        <SubIcon className="w-3.5 h-3.5" />
                        <span>{sub.label}</span>
                      </button>
                    );
                  })}
                </div>

                {!entitlement?.verifiedBusiness && (
                  <button
                    type="button"
                    onClick={() => setTab('plans')}
                    className="min-h-[36px] px-3.5 rounded-xl cl-accent-soft cl-accent-text text-xs font-semibold whitespace-nowrap"
                  >
                    Get Verified Business Badge
                  </button>
                )}
              </div>

              {/* SUBTAB 2A: STOREFRONT PROFILE & SHORT LINK */}
              {bizSubTab === 'profile' && (
                <form onSubmit={handleSaveBusiness} className="space-y-4">
                  {/* WhatsApp Business Short Link Card */}
                  <div className="rounded-2xl border cl-border cl-surface-2 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold cl-text">
                        <Link2 className="w-3.5 h-3.5 cl-accent-text" />
                        <span>Direct Business Short Link</span>
                      </div>
                      <p className="text-xs cl-text-muted font-mono truncate mt-0.5">
                        {businessShortLink}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(businessShortLink);
                        setCopiedBizLink(true);
                        setTimeout(() => setCopiedBizLink(false), 1800);
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl cl-surface border cl-border text-xs font-semibold cl-text flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                    >
                      {copiedBizLink ? (
                        <Check className="w-3.5 h-3.5 cl-accent-text" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedBizLink ? 'Copied Short Link' : 'Copy Short Link'}</span>
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Business Name
                      </label>
                      <input
                        type="text"
                        value={bizName}
                        onChange={(e) => setBizName(e.target.value)}
                        placeholder="e.g. Studio Pixel Design"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Business Category
                      </label>
                      <input
                        type="text"
                        value={bizCategory}
                        onChange={(e) => setBizCategory(e.target.value)}
                        placeholder="e.g. Consulting, Retail, Coaching"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {BUSINESS_CATEGORIES.slice(0, 4).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setBizCategory(cat)}
                            className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                              bizCategory === cat
                                ? 'cl-accent-soft border-[var(--cl-accent)]/40 cl-accent-text font-semibold'
                                : 'cl-surface cl-border cl-text-muted hover:cl-text'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Business Contact Email
                      </label>
                      <input
                        type="email"
                        value={bizEmail}
                        onChange={(e) => setBizEmail(e.target.value)}
                        placeholder="hello@yourbusiness.com"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Website URL (https://)
                      </label>
                      <input
                        type="url"
                        value={bizWebsite}
                        onChange={(e) => setBizWebsite(e.target.value)}
                        placeholder="https://example.com"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Business Description
                      </label>
                      <textarea
                        rows={2}
                        value={bizDesc}
                        onChange={(e) => setBizDesc(e.target.value)}
                        placeholder="Describe your products, consultations, or services available in CipherLine..."
                        className="w-full px-3.5 py-2.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Location / Address
                      </label>
                      <input
                        type="text"
                        value={bizAddress}
                        onChange={(e) => setBizAddress(e.target.value)}
                        placeholder="City or storefront address"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Operating Hours
                      </label>
                      <input
                        type="text"
                        value={bizHours}
                        onChange={(e) => setBizHours(e.target.value)}
                        placeholder="e.g. Mon–Sat · 9 AM – 7 PM"
                        className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {HOURS_PRESETS.map((hp) => (
                          <button
                            key={hp}
                            type="button"
                            onClick={() => setBizHours(hp)}
                            className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                              bizHours === hp
                                ? 'cl-accent-soft border-[var(--cl-accent)]/40 cl-accent-text font-semibold'
                                : 'cl-surface cl-border cl-text-muted hover:cl-text'
                            }`}
                          >
                            {hp}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                      <div>
                        <label className="block text-xs font-medium cl-text-muted mb-1">
                          Default Booking Rate (USD)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={bizRate}
                          onChange={(e) => setBizRate(e.target.value)}
                          className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text font-mono tabular-nums focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium cl-text-muted mb-1">
                          Payout UPI / Handle
                        </label>
                        <input
                          type="text"
                          value={bizPayoutUpi}
                          onChange={(e) => setBizPayoutUpi(e.target.value)}
                          placeholder="name@upi"
                          className="w-full min-h-[42px] px-3.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text font-mono focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium cl-text-muted mb-1">
                        Storefront Highlight Line (auto-updated when editing Catalog)
                      </label>
                      <textarea
                        rows={2}
                        value={bizCatalog}
                        onChange={(e) => setBizCatalog(e.target.value)}
                        placeholder="e.g. 1:1 Video Consult - $25 · Monthly Retainer - $99"
                        className="w-full px-3.5 py-2.5 rounded-xl cl-surface-2 border cl-border text-sm cl-text focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={savingBiz}
                      className="min-h-[42px] px-5 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                    >
                      {savingBiz ? 'Saving Storefront...' : 'Save Business Storefront'}
                    </button>
                  </div>
                </form>
              )}

              {/* SUBTAB 2B: STRUCTURED PRODUCT & SERVICE CATALOG */}
              {bizSubTab === 'catalog' && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleSaveCatalogItem}
                    className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold cl-text">
                        {editingCatalogId
                          ? 'Edit Catalog Item'
                          : 'Add Product or Service to Catalog (Max 12)'}
                      </h4>
                      {editingCatalogId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatalogId(null);
                            setCatTitle('');
                            setCatPrice('25');
                            setCatDesc('');
                          }}
                          className="text-xs cl-text-muted hover:cl-text"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={catTitle}
                        onChange={(e) => setCatTitle(e.target.value)}
                        placeholder="Item or service title"
                        className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        max="50000"
                        step="0.5"
                        value={catPrice}
                        onChange={(e) => setCatPrice(e.target.value)}
                        placeholder="Price USD"
                        className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs font-mono tabular-nums cl-text focus:outline-none"
                      />
                      <input
                        type="text"
                        maxLength={40}
                        value={catCategory}
                        onChange={(e) => setCatCategory(e.target.value)}
                        placeholder="Category (e.g. Coaching, Design)"
                        className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap sm:flex-nowrap gap-2.5">
                      <input
                        type="text"
                        maxLength={200}
                        value={catDesc}
                        onChange={(e) => setCatDesc(e.target.value)}
                        placeholder="Short description, delivery time, or included deliverables..."
                        className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={
                          savingCatalog ||
                          !catTitle.trim() ||
                          (!editingCatalogId && catalogItems.length >= 12)
                        }
                        className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{editingCatalogId ? 'Update Item' : 'Add to Catalog'}</span>
                      </button>
                    </div>
                  </form>

                  {catalogItems.length === 0 ? (
                    <div className="rounded-2xl border cl-border cl-surface-2 p-6 text-center space-y-1.5">
                      <Package className="w-7 h-7 cl-text-subtle mx-auto" />
                      <p className="text-sm font-semibold cl-text">No catalog items yet</p>
                      <p className="text-xs cl-text-muted">
                        Add products, packages, or paid consultations above so customers can browse
                        and book directly from your Contact Info storefront.
                      </p>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {catalogItems.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-2xl border cl-border cl-surface-2 p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-bold cl-text leading-snug">{item.title}</p>
                              <span className="font-mono tabular-nums text-sm font-bold cl-accent-text shrink-0">
                                ${item.priceUsd.toFixed(2)}
                              </span>
                            </div>
                            <p className="text-[11px] cl-text-muted">
                              {item.category} ·{' '}
                              <span
                                className={
                                  item.inStock ? 'text-emerald-500 font-medium' : 'text-amber-500'
                                }
                              >
                                {item.inStock ? 'Available' : 'Paused'}
                              </span>
                            </p>
                            {item.description && (
                              <p className="text-xs cl-text-muted leading-relaxed">
                                {item.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t cl-border">
                            <button
                              type="button"
                              disabled={savingCatalog}
                              onClick={() => void handleToggleCatalogStock(item.id)}
                              className="min-h-[34px] px-2.5 rounded-lg cl-surface border cl-border text-[11px] font-medium cl-text"
                            >
                              {item.inStock ? 'Mark Paused' : 'Mark Available'}
                            </button>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatalogId(item.id);
                                  setCatTitle(item.title);
                                  setCatPrice(String(item.priceUsd));
                                  setCatCategory(item.category);
                                  setCatDesc(item.description);
                                }}
                                aria-label={`Edit ${item.title}`}
                                className="min-h-[34px] min-w-[34px] rounded-lg cl-surface border cl-border flex items-center justify-center cl-text-muted hover:cl-text"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={savingCatalog}
                                onClick={() => void handleDeleteCatalogItem(item.id)}
                                aria-label={`Delete ${item.title}`}
                                className="min-h-[34px] min-w-[34px] rounded-lg cl-surface border cl-border flex items-center justify-center cl-text-muted hover:text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SUBTAB 2C: MESSAGING AUTOMATION & QUICK REPLIES */}
              {bizSubTab === 'automation' && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleSaveAutomation}
                    className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold cl-text flex items-center gap-1.5">
                          <MessageSquareText className="w-4 h-4 cl-accent-text" />
                          <span>Greeting &amp; Away Auto-Responders</span>
                        </h4>
                        <p className="text-xs cl-text-muted mt-0.5">
                          Automatically greet new customers and show your availability inside chats.
                        </p>
                      </div>
                    </div>

                    {/* Greeting Message */}
                    <div className="p-3.5 rounded-xl cl-surface border cl-border space-y-2.5">
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <span className="text-xs font-semibold cl-text block">
                            Greeting Message
                          </span>
                          <span className="text-[11px] cl-text-muted">
                            Sent when a new customer messages you for the first time
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={greetingEnabled}
                          onChange={(e) => setGreetingEnabled(e.target.checked)}
                          className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                        />
                      </label>
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={greetingText}
                        onChange={(e) => setGreetingText(e.target.value)}
                        placeholder="Welcome message..."
                        className="w-full px-3 py-2 rounded-xl cl-surface-2 border cl-border text-xs cl-text focus:outline-none"
                      />
                    </div>

                    {/* Away Message */}
                    <div className="p-3.5 rounded-xl cl-surface border cl-border space-y-2.5">
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <span className="text-xs font-semibold cl-text block">Away Message</span>
                          <span className="text-[11px] cl-text-muted">
                            Displayed to visitors &amp; sent when you are unavailable
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={awayEnabled}
                          onChange={(e) => setAwayEnabled(e.target.checked)}
                          className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                        />
                      </label>
                      <div className="grid sm:grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'always', label: 'Always send' },
                            { id: 'outside_hours', label: 'Outside business hours' },
                            { id: 'custom', label: 'Custom schedule' },
                          ] as const
                        ).map((sched) => (
                          <button
                            key={sched.id}
                            type="button"
                            onClick={() => setAwaySchedule(sched.id)}
                            className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                              awaySchedule === sched.id
                                ? 'cl-accent-soft border-[var(--cl-accent)]/40 cl-accent-text'
                                : 'cl-surface-2 cl-border cl-text-muted'
                            }`}
                          >
                            {sched.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={awayText}
                        onChange={(e) => setAwayText(e.target.value)}
                        placeholder="Away auto-reply text..."
                        className="w-full px-3 py-2 rounded-xl cl-surface-2 border cl-border text-xs cl-text focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingAuto}
                        className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                      >
                        {savingAuto ? 'Saving...' : 'Save Automation Rules'}
                      </button>
                    </div>
                  </form>

                  {/* Quick Replies Manager */}
                  <div className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold cl-text flex items-center gap-1.5">
                          <Zap className="w-4 h-4 cl-accent-text" />
                          <span>Synced Quick Replies (/shortcut)</span>
                        </h4>
                        <p className="text-xs cl-text-muted">
                          Type <span className="font-mono cl-text">/</span> in any chat composer to
                          insert saved replies instantly.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={savingQr}
                        onClick={() => void handleInstallBusinessQuickReplies()}
                        className="min-h-[36px] px-3 rounded-xl cl-surface border cl-border text-xs font-semibold cl-accent-text whitespace-nowrap"
                      >
                        Add Business Pack
                      </button>
                    </div>

                    <div className="divide-y cl-border border cl-border rounded-xl cl-surface max-h-56 overflow-y-auto">
                      {quickReplies.map((qr) => (
                        <div
                          key={qr.shortcut}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-mono font-bold cl-accent-text mr-2">
                              /{qr.shortcut}
                            </span>
                            <span className="text-xs cl-text">{qr.text}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void persistSyncedQuickReplies(
                                quickReplies.filter((x) => x.shortcut !== qr.shortcut),
                              )
                            }
                            aria-label={`Remove /${qr.shortcut}`}
                            className="min-h-[32px] min-w-[32px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={handleAddQuickReply}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2"
                    >
                      <input
                        type="text"
                        value={qrShortcut}
                        onChange={(e) => setQrShortcut(e.target.value)}
                        placeholder="/shortcut"
                        maxLength={24}
                        className="w-28 min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs font-mono cl-text focus:outline-none"
                      />
                      <input
                        type="text"
                        value={qrText}
                        onChange={(e) => setQrText(e.target.value)}
                        placeholder="Quick reply message template..."
                        maxLength={300}
                        className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingQr || !qrShortcut.trim() || !qrText.trim()}
                        className="min-h-[40px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                      >
                        Save Reply
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* SUBTAB 2D: CRM CUSTOMER LABELS */}
              {bizSubTab === 'crm' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border cl-border cl-surface-2 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold cl-text flex items-center gap-1.5">
                        <Tag className="w-4 h-4 cl-accent-text" />
                        <span>Customer CRM Labels</span>
                      </h4>
                      <p className="text-xs cl-text-muted mt-0.5">
                        Organize customer conversations into sales stages right from your Chats filter
                        bar.
                      </p>
                    </div>
                    {onUpdateCustomLists && (
                      <button
                        type="button"
                        disabled={savingLabels}
                        onClick={() => void handleInstallCrmPresetLabels()}
                        className="min-h-[38px] px-3.5 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                      >
                        Install Business CRM Labels
                      </button>
                    )}
                  </div>

                  {onUpdateCustomLists && (
                    <form
                      onSubmit={handleAddCrmLabel}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2"
                    >
                      <input
                        type="text"
                        value={newLabelName}
                        onChange={(e) => setNewLabelName(e.target.value)}
                        placeholder="Create custom customer label (e.g. Wholesale Inquiry)..."
                        maxLength={32}
                        className="flex-1 min-w-[200px] min-h-[40px] px-3.5 rounded-xl cl-surface-2 border cl-border text-xs cl-text focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={savingLabels || !newLabelName.trim() || customLists.length >= 12}
                        className="min-h-[40px] px-4 rounded-xl cl-surface border cl-border text-xs font-semibold cl-text disabled:opacity-50 whitespace-nowrap"
                      >
                        Add Label
                      </button>
                    </form>
                  )}

                  {customLists.length === 0 ? (
                    <p className="text-xs cl-text-subtle py-4 text-center">
                      No labels added yet. Click &ldquo;Install Business CRM Labels&rdquo; above to
                      populate Lead, Pending Payment, Paid, and VIP filters.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {customLists.map((label) => {
                        const taggedCount = inbox.filter((item) =>
                          item.listTags?.includes(label),
                        ).length;
                        return (
                          <div
                            key={label}
                            className="rounded-xl border cl-border cl-surface-2 px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold cl-text truncate">{label}</p>
                              <p className="text-[11px] cl-text-muted font-mono tabular-nums">
                                {taggedCount} {taggedCount === 1 ? 'chat' : 'chats'} tagged
                              </p>
                            </div>
                            {onUpdateCustomLists && (
                              <button
                                type="button"
                                disabled={savingLabels}
                                onClick={async () => {
                                  setSavingLabels(true);
                                  try {
                                    await onUpdateCustomLists(
                                      customLists.filter((l) => l !== label),
                                    );
                                  } finally {
                                    setSavingLabels(false);
                                  }
                                }}
                                aria-label={`Delete label ${label}`}
                                className="min-h-[32px] min-w-[32px] rounded-lg cl-text-muted hover:text-rose-500 flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CREATOR STUDIO & CHANNELS */}
          {tab === 'channels' && (
            <div className="space-y-5">
              {/* Creator Analytics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted flex items-center gap-1">
                    <TrendingUp className="w-3 h-3 cl-accent-text" />
                    <span>Net Creator Payout</span>
                  </p>
                  <p className="text-lg font-bold cl-text font-mono tabular-nums mt-0.5">
                    ${creatorMetrics.netEarnings.toFixed(2)}
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums">
                    Gross ${creatorMetrics.grossRevenue.toFixed(2)}
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Channel Followers</p>
                  <p className="text-lg font-bold cl-text font-mono tabular-nums mt-0.5">
                    {creatorMetrics.totalFollowers}
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums">
                    Across {myOwnedChannels.length} channels
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Paid Subscribers</p>
                  <p className="text-lg font-bold cl-accent-text font-mono tabular-nums mt-0.5">
                    {creatorMetrics.totalPaidSubs}
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums">
                    Platform fee {monetizationConfig.platformFeePct}%
                  </p>
                </div>
                <div className="rounded-xl border cl-border cl-surface-2 p-3.5">
                  <p className="text-[11px] cl-text-muted">Seller Orders</p>
                  <p className="text-lg font-bold cl-text font-mono tabular-nums mt-0.5">
                    {creatorMetrics.paidCount} paid
                  </p>
                  <p className="text-[11px] cl-text-subtle font-mono tabular-nums">
                    {creatorMetrics.pendingCount} pending review
                  </p>
                </div>
              </div>

              {/* Creator Bio & Paid Consultation Settings */}
              <form
                onSubmit={handleSaveCreatorProfile}
                className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold cl-text">
                      Creator Profile &amp; Paid Consultation Rate
                    </h3>
                    <p className="text-xs cl-text-muted">
                      Set your creator bio, 1:1 paid call rate, and payout UPI handle.
                    </p>
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    maxLength={240}
                    value={creatorBio}
                    onChange={(e) => setCreatorBio(e.target.value)}
                    placeholder="Creator bio & subscriber perks..."
                    className="sm:col-span-1 min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                  />
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="0.5"
                    value={creatorCallRate}
                    onChange={(e) => setCreatorCallRate(e.target.value)}
                    placeholder="Paid 1:1 Call Rate (USD)"
                    aria-label="Paid 1:1 Call Rate USD"
                    className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs font-mono tabular-nums cl-text focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={100}
                    value={creatorPayoutUpi}
                    onChange={(e) => setCreatorPayoutUpi(e.target.value)}
                    placeholder="Creator Payout UPI / Handle"
                    className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs font-mono cl-text focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingCreator}
                    className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingCreator ? 'Saving...' : 'Save Creator Settings'}
                  </button>
                </div>
              </form>

              {/* Channels List + Boost + Inline Pricing */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold cl-text">
                      Your Broadcast Channels &amp; Monetization
                    </h3>
                    <p className="text-xs cl-text-muted font-mono tabular-nums">
                      7-Day Directory Boost: ${monetizationConfig.channelBoostDailyUsd.toFixed(2)} ·
                      Platform Fee: {monetizationConfig.platformFeePct}%
                    </p>
                  </div>
                  {onOpenChannelStudio && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenChannelStudio();
                      }}
                      className="min-h-[36px] px-3.5 rounded-xl cl-surface-2 border cl-border text-xs font-semibold cl-accent-text whitespace-nowrap"
                    >
                      Open Updates &amp; Channels
                    </button>
                  )}
                </div>

                {myOwnedChannels.length === 0 ? (
                  <div className="rounded-2xl border cl-border cl-surface-2 p-6 text-center space-y-2">
                    <Megaphone className="w-8 h-8 cl-text-subtle mx-auto" />
                    <p className="text-sm font-semibold cl-text">
                      You haven&apos;t created a channel yet
                    </p>
                    <p className="text-xs cl-text-muted">
                      Launch a public or paid VIP subscriber channel in the Updates tab to monetize
                      broadcasts.
                    </p>
                    {onOpenChannelStudio && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenChannelStudio();
                        }}
                        className="mt-2 min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold"
                      >
                        Create Channel in Updates
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {myOwnedChannels.map((ch) => {
                      const isPromotedActive =
                        Boolean(ch.isPromoted) && (ch.promotedUntilMs || 0) > Date.now();
                      const isEditing = editingChannelId === ch.channelId;
                      return (
                        <div
                          key={ch.channelId}
                          className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold cl-text truncate">
                                  {ch.name}
                                </span>
                                {ch.verified && (
                                  <BadgeCheck className="w-4 h-4 cl-accent-text shrink-0" />
                                )}
                                <span className="text-[11px] cl-text-muted font-mono tabular-nums">
                                  {ch.followerCount} followers ·{' '}
                                  {ch.isPaidChannel
                                    ? `$${(ch.subscriptionPriceUsd || 0).toFixed(2)}/mo · ${(ch.paidSubscriberUids || []).length} paid`
                                    : 'Free Channel'}
                                  {isPromotedActive ? ' · Promoted Active' : ''}
                                </span>
                              </div>
                              <p className="text-xs cl-text-muted truncate mt-0.5">
                                {ch.description}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingChannelId(null);
                                  } else {
                                    setEditingChannelId(ch.channelId);
                                    setEditChName(ch.name);
                                    setEditChDesc(ch.description);
                                    setEditChCat(ch.category);
                                    setEditChPaid(Boolean(ch.isPaidChannel));
                                    setEditChPrice(
                                      ch.subscriptionPriceUsd && ch.subscriptionPriceUsd > 0
                                        ? String(ch.subscriptionPriceUsd)
                                        : '4.99',
                                    );
                                  }
                                }}
                                className="min-h-[38px] px-3 rounded-xl cl-surface border cl-border text-xs font-semibold cl-text flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{isEditing ? 'Close' : 'Edit & Price'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyId === `boost_${ch.channelId}`}
                                onClick={() =>
                                  void startPurchase({
                                    key: `boost_${ch.channelId}`,
                                    itemType: 'channel_boost',
                                    itemId: ch.channelId,
                                    itemTitle: `7-Day Boost: ${ch.name}`,
                                    cycle: 'one_time',
                                    amountUsd: monetizationConfig.channelBoostDailyUsd,
                                  })
                                }
                                className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold shrink-0 disabled:opacity-60 whitespace-nowrap"
                              >
                                {busyId === `boost_${ch.channelId}`
                                  ? 'Starting...'
                                  : `Boost ($${monetizationConfig.channelBoostDailyUsd.toFixed(2)})`}
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <form
                              onSubmit={handleSaveEditedChannel}
                              className="pt-3 border-t cl-border space-y-3"
                            >
                              <div className="grid sm:grid-cols-3 gap-2.5">
                                <input
                                  type="text"
                                  required
                                  maxLength={100}
                                  value={editChName}
                                  onChange={(e) => setEditChName(e.target.value)}
                                  placeholder="Channel name"
                                  className="min-h-[38px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                                />
                                <select
                                  value={editChCat}
                                  onChange={(e) =>
                                    setEditChCat(e.target.value as Channel['category'])
                                  }
                                  className="min-h-[38px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                                >
                                  {CHANNEL_CATEGORIES.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.label}
                                    </option>
                                  ))}
                                </select>
                                <div className="flex items-center gap-2 px-3 rounded-xl cl-surface border cl-border min-h-[38px]">
                                  <label className="flex items-center gap-2 text-xs font-medium cl-text cursor-pointer flex-1">
                                    <input
                                      type="checkbox"
                                      checked={editChPaid}
                                      onChange={(e) => setEditChPaid(e.target.checked)}
                                      className="w-4 h-4 accent-[var(--cl-accent)] rounded"
                                    />
                                    <span>Paid VIP</span>
                                  </label>
                                  {editChPaid && (
                                    <input
                                      type="number"
                                      min="0.5"
                                      max="500"
                                      step="0.5"
                                      value={editChPrice}
                                      onChange={(e) => setEditChPrice(e.target.value)}
                                      className="w-20 min-h-[30px] px-2 rounded-lg cl-surface-2 border cl-border text-xs font-mono tabular-nums cl-text focus:outline-none"
                                      aria-label="Subscription Price USD"
                                    />
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap sm:flex-nowrap gap-2.5">
                                <input
                                  type="text"
                                  maxLength={300}
                                  value={editChDesc}
                                  onChange={(e) => setEditChDesc(e.target.value)}
                                  placeholder="Channel description..."
                                  className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={busyId === `ch_edit_${ch.channelId}`}
                                  className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                                >
                                  Save Channel
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: STICKER STORE */}
          {tab === 'stickers' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold cl-text">Premium Creator Sticker Packs</h3>
                <p className="text-xs cl-text-muted">
                  Unlock one-time packs or get all packs automatically with CipherLine Business.
                </p>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                {premiumPacks.map((pack) => {
                  const unlocked = isStickerPackUnlocked(pack.id, entitlement, isAdmin);
                  const previewStickers = STICKER_CATALOG.filter((s) => s.pack === pack.id);
                  return (
                    <div
                      key={pack.id}
                      className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold cl-text">{pack.title}</div>
                          <p className="text-xs cl-text-muted mt-0.5">{pack.description}</p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-bold cl-accent-text shrink-0">
                          ${pack.priceUsd.toFixed(2)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 place-items-center py-2">
                        {previewStickers.slice(0, 6).map((st) => (
                          <div key={st.id} className="flex flex-col items-center gap-1">
                            <StickerGraphic stickerId={st.id} size={68} />
                          </div>
                        ))}
                      </div>
                      {unlocked ? (
                        <div className="min-h-[40px] rounded-xl bg-emerald-500/15 text-emerald-500 text-xs font-semibold flex items-center justify-center gap-1.5">
                          <Check className="w-4 h-4" />
                          Unlocked in Sticker Picker
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === `pack_${pack.id}`}
                          onClick={() =>
                            void startPurchase({
                              key: `pack_${pack.id}`,
                              itemType: 'sticker_pack',
                              itemId: pack.id,
                              itemTitle: `Sticker Pack: ${pack.title}`,
                              cycle: 'one_time',
                              amountUsd: pack.priceUsd,
                            })
                          }
                          className="w-full min-h-[40px] rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-60"
                        >
                          {busyId === `pack_${pack.id}`
                            ? 'Creating Order...'
                            : `Unlock ${pack.title} ($${pack.priceUsd.toFixed(2)})`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: TEAM WORKSPACES */}
          {tab === 'workspaces' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateOrg}
                className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold cl-text">
                      Create White-Label Team Workspace
                    </h3>
                    <p className="text-xs cl-text-muted font-mono tabular-nums">
                      ${monetizationConfig.orgSeatMonthlyUsd.toFixed(2)}/seat/month · Custom
                      branding banner &amp; team directory
                    </p>
                  </div>
                </div>
                <div className="grid sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Organization Name"
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                  />
                  <input
                    type="text"
                    value={orgTagline}
                    onChange={(e) => setOrgTagline(e.target.value)}
                    placeholder="Team Tagline"
                    className="min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={orgColor}
                      onChange={(e) => setOrgColor(e.target.value)}
                      className="h-[40px] w-12 rounded-xl cl-surface border cl-border p-1 cursor-pointer"
                      aria-label="Workspace brand color"
                    />
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={orgSeats}
                      onChange={(e) => setOrgSeats(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text font-mono focus:outline-none"
                      aria-label="Seats"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyId === 'create_org' || !orgName.trim()}
                    className="min-h-[38px] px-4 rounded-xl cl-accent-bg text-xs font-semibold disabled:opacity-60"
                  >
                    Create Workspace
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {orgs.map((org) => {
                  const seatTotalUsd = Number(
                    (org.seatsPurchased * monetizationConfig.orgSeatMonthlyUsd).toFixed(2),
                  );
                  const isOwner = org.ownerUid === currentUser.uid;
                  return (
                    <div
                      key={org.orgId}
                      className="rounded-2xl border cl-border cl-surface-2 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-4 h-4 rounded-md shrink-0 border cl-border"
                            style={{ backgroundColor: org.brandColor }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold cl-text">{org.name}</span>
                              <span className="text-[11px] font-semibold uppercase font-mono cl-text-muted">
                                · {org.status}
                              </span>
                            </div>
                            <p className="text-xs cl-text-muted truncate">{org.tagline}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs cl-text-muted font-mono tabular-nums flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
                            {org.memberUids.length}/{org.seatsPurchased} seats
                          </span>
                          {org.status !== 'active' && isOwner && (
                            <button
                              type="button"
                              disabled={busyId === `org_pay_${org.orgId}`}
                              onClick={() =>
                                void startPurchase({
                                  key: `org_pay_${org.orgId}`,
                                  itemType: 'org_license',
                                  itemId: org.orgId,
                                  itemTitle: `Team License (${org.seatsPurchased} seats): ${org.name}`,
                                  cycle: 'monthly',
                                  amountUsd: Math.max(0.5, seatTotalUsd),
                                })
                              }
                              className="min-h-[36px] px-3 rounded-xl cl-accent-bg text-xs font-semibold whitespace-nowrap"
                            >
                              Activate (${seatTotalUsd.toFixed(2)}/mo)
                            </button>
                          )}
                        </div>
                      </div>

                      {isOwner && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t cl-border">
                          <input
                            type="text"
                            value={memberUidInput[org.orgId] || ''}
                            onChange={(e) =>
                              setMemberUidInput((prev) => ({
                                ...prev,
                                [org.orgId]: e.target.value,
                              }))
                            }
                            placeholder="Add team member UID"
                            className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-xl cl-surface border cl-border text-xs cl-text font-mono focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const nextUid = (memberUidInput[org.orgId] || '').trim();
                              if (!nextUid) return;
                              await updateOrgWorkspaceBranding(org.orgId, {
                                name: org.name,
                                tagline: org.tagline,
                                brandColor: org.brandColor,
                                memberUids: [...org.memberUids, nextUid],
                              });
                              setMemberUidInput((prev) => ({ ...prev, [org.orgId]: '' }));
                              onNotify('Added member UID to workspace.');
                            }}
                            className="min-h-[36px] px-3 rounded-xl cl-surface border cl-border text-xs font-semibold cl-text whitespace-nowrap"
                          >
                            Add Seat Member
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom Orders, Invoices & Receipts Ledger */}
          <div className="pt-4 border-t cl-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h3 className="text-xs font-bold uppercase tracking-wider cl-text-muted flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Orders &amp; Payouts ({filteredOrders.length})</span>
                </h3>
                <div className="inline-flex items-center p-0.5 rounded-lg cl-surface-2 border cl-border">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'purchases', label: 'Purchases' },
                      { id: 'sales', label: 'Customer Sales' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        orderFilter === f.id ? 'cl-accent-bg' : 'cl-text-muted hover:cl-text'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {orders.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="min-h-[32px] px-3 rounded-lg cl-surface-2 border cl-border text-[11px] font-semibold cl-text flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3 h-3 cl-accent-text" />
                    <span>Export CSV</span>
                  </button>
                )}
                {bizWebsite && sanitizeSafePaymentUrl(bizWebsite) && (
                  <a
                    href={sanitizeSafePaymentUrl(bizWebsite)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs cl-accent-text flex items-center gap-1 hover:underline"
                  >
                    Storefront Link
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <p className="text-xs cl-text-subtle">
                No purchases or payment orders in this view yet. Upgrades, sticker packs, channel
                boosts, and in-chat invoices appear here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {filteredOrders.slice(0, 12).map((order) => {
                  const isBuyer = order.buyerUid === currentUser.uid;
                  const isSeller = order.sellerUid === currentUser.uid;
                  const canSubmitProof =
                    isBuyer && (order.status === 'pending' || order.status === 'awaiting_review');
                  const canSellerConfirm =
                    isSeller &&
                    order.itemType === 'chat_payment' &&
                    (order.status === 'pending' || order.status === 'awaiting_review');
                  return (
                    <div
                      key={order.orderId}
                      className="rounded-2xl border cl-border cl-surface-2 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold cl-text">{order.itemTitle}</span>
                          <span
                            className={`text-[11px] font-semibold uppercase ${
                              order.status === 'paid'
                                ? 'text-emerald-500'
                                : order.status === 'awaiting_review'
                                  ? 'text-amber-500'
                                  : order.status === 'cancelled' || order.status === 'refunded'
                                    ? 'text-rose-500'
                                    : 'cl-text-muted'
                            }`}
                          >
                            · {order.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] cl-text-muted font-mono tabular-nums">
                          {order.orderId} · ${order.amountUsd.toFixed(2)} {order.currency}
                          {isSeller && order.netSellerUsd > 0
                            ? ` (Net $${order.netSellerUsd.toFixed(2)})`
                            : ''}
                          {order.gatewayRef ? ` · Ref: ${order.gatewayRef}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canSellerConfirm && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === `seller_paid_${order.orderId}`}
                              onClick={async () => {
                                setBusyId(`seller_paid_${order.orderId}`);
                                try {
                                  await sellerConfirmChatPayment(order.orderId, 'paid');
                                  onNotify(`Order ${order.orderId} marked Paid.`);
                                } finally {
                                  setBusyId('');
                                }
                              }}
                              className="min-h-[34px] px-3 rounded-xl cl-accent-bg text-[11px] font-semibold whitespace-nowrap"
                            >
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `seller_cancel_${order.orderId}`}
                              onClick={async () => {
                                setBusyId(`seller_cancel_${order.orderId}`);
                                try {
                                  await sellerConfirmChatPayment(order.orderId, 'cancelled');
                                  onNotify(`Order ${order.orderId} cancelled.`);
                                } finally {
                                  setBusyId('');
                                }
                              }}
                              className="min-h-[34px] px-3 rounded-xl cl-surface border cl-border text-[11px] font-semibold text-rose-500 whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </>
                        )}

                        {canSubmitProof && (
                          <>
                            {stripeConfigured && (
                              <button
                                type="button"
                                disabled={busyId === `stripe_${order.orderId}`}
                                onClick={() => void handlePayWithStripe(order)}
                                className="min-h-[34px] px-3 rounded-xl cl-accent-bg text-[11px] font-semibold whitespace-nowrap"
                              >
                                Pay Card
                              </button>
                            )}
                            <input
                              type="text"
                              value={proofInputs[order.orderId] || ''}
                              onChange={(e) =>
                                setProofInputs((prev) => ({
                                  ...prev,
                                  [order.orderId]: e.target.value,
                                }))
                              }
                              placeholder="UPI / Txn Ref"
                              className="min-h-[34px] w-36 px-2.5 rounded-xl cl-surface border cl-border text-xs cl-text font-mono focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={
                                busyId === `proof_${order.orderId}` ||
                                !(proofInputs[order.orderId] || '').trim()
                              }
                              onClick={() => void handleSubmitProof(order)}
                              className="min-h-[34px] px-3 rounded-xl cl-surface border cl-border text-[11px] font-semibold cl-text disabled:opacity-50 whitespace-nowrap"
                            >
                              Submit Ref
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
