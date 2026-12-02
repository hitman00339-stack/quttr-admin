'use client';

import { Suspense, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  MapPin,
  Star,
  Scissors,
  Clock,
  ArrowLeft,
  ArrowUpRight,
  Download,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  SlidersHorizontal,
  Users,
  Phone,
} from 'lucide-react';

// ═══════════════════════════════════════════════════════════════════
// CONFIGURATION & STORE URLS
// ═══════════════════════════════════════════════════════════════════
const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'https://quttr-backend.onrender.com/api/v1';

const CUSTOMER_PKG = 'com.quttr.quttr_app';
const BUSINESS_PKG = 'com.quttr.business';

const CUSTOMER_PLAY_WEB_URL = `https://play.google.com/store/apps/details?id=${CUSTOMER_PKG}&pcampaignid=web_share`;
const CUSTOMER_PLAY_APP_URL = `market://details?id=${CUSTOMER_PKG}`;
const CUSTOMER_IOS_APP_URL = 'https://apps.apple.com/in/search?term=QUTTR';

const BUSINESS_PLAY_WEB_URL = `https://play.google.com/store/apps/details?id=${BUSINESS_PKG}&pcampaignid=web_share`;
const BUSINESS_PLAY_APP_URL = `market://details?id=${BUSINESS_PKG}`;
const BUSINESS_IOS_APP_URL = 'https://apps.apple.com/in/search?term=QUTTR%20Business';

const SALON_LOCATION_TYPES = new Set(['barber_shop', 'salon']);
const GENERIC_SALON_TOKENS = new Set([
  'hair',
  'cutting',
  'cut',
  'salon',
  'saloon',
  'parlor',
  'parlour',
  'parlar',
  'parler',
  'men',
  'mens',
  'unisex',
  'studio',
  'shop',
  'the',
  'new',
  'हेयर',
  'कटिंग',
  'सैलून',
  'पार्लर',
  'न्यू',
]);

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════
function makeSessionId() {
  if (typeof window === 'undefined') return '';
  try {
    if (window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
  } catch (e) {}
  return 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function detectPlatform() {
  if (typeof window === 'undefined') return 'other';
  const ua = (window.navigator.userAgent || '').toLowerCase();
  const isTouchMac =
    ua.includes('macintosh') &&
    typeof window.navigator.maxTouchPoints === 'number' &&
    window.navigator.maxTouchPoints > 1;
  if (/iphone|ipad|ipod/.test(ua) || isTouchMac) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'other';
}

function cleanPhone(phone) {
  return String(phone || '')
    .replace(/\D/g, '')
    .slice(-10);
}

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function meaningfulTokens(name) {
  return normalizeText(name)
    .split(' ')
    .filter((t) => t && !GENERIC_SALON_TOKENS.has(t));
}

function getShopImages(shop) {
  if (!shop) return [];
  const candidates = [
    shop.coverPhoto,
    ...(Array.isArray(shop.photos) ? shop.photos : []),
    shop.profilePhoto,
    shop.logoUrl,
  ];
  const seen = new Set();
  return candidates.filter((url) => {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed.length < 6 || seen.has(trimmed)) return false;
    seen.add(trimmed);
    return true;
  });
}

function formatShopLocation(shop, activation) {
  const addr = shop?.address || {};
  const parts = [addr.area, addr.city, addr.state]
    .filter((p) => p && String(p).trim() && String(p).trim().toLowerCase() !== 'null');
  const unique = [];
  parts.forEach((p) => {
    const val = String(p).trim();
    if (!unique.some((u) => u.toLowerCase() === val.toLowerCase())) {
      unique.push(val);
    }
  });
  if (unique.length > 0) return unique.slice(0, 2).join(', ');
  if (addr.fullAddress) return addr.fullAddress;

  const actLoc = activation?.location || {};
  const actParts = [actLoc.landmark, actLoc.town, actLoc.area, actLoc.city, actLoc.state]
    .filter((p) => p && String(p).trim());
  const actUnique = [];
  actParts.forEach((p) => {
    const val = String(p).trim();
    if (!actUnique.some((u) => u.toLowerCase() === val.toLowerCase())) {
      actUnique.push(val);
    }
  });
  return actUnique.slice(0, 2).join(', ') || 'India';
}

function getWaitingCount(shop) {
  if (!shop) return 0;
  const raw =
    shop.liveQueue?.currentWaitingCount ??
    shop.currentWaitingCount ??
    shop.liveQueue?.waitingCount ??
    0;
  return Math.max(0, Number(raw) || 0);
}

function getRatingInfo(shop) {
  const avg = Number(shop?.rating?.average || 0);
  const count = Number(shop?.rating?.totalReviews || 0);
  return {
    average: avg > 0 ? avg.toFixed(1) : 'New',
    hasReviews: count > 0 && avg > 0,
    count,
  };
}

function getStartingPrice(shop) {
  const services = Array.isArray(shop?.services) ? shop.services : [];
  const validPrices = services
    .filter((s) => s && s.isAvailable !== false && Number(s.price) > 0)
    .map((s) => Number(s.price));
  if (validPrices.length === 0) return null;
  return Math.min(...validPrices);
}

function matchActivationToShop(activation, shops) {
  if (!activation || !Array.isArray(shops) || shops.length === 0) return null;

  // 1. Direct shop_id match if present
  if (activation.shop_id) {
    const byId = shops.find((s) => String(s._id) === String(activation.shop_id));
    if (byId) return byId;
  }

  // 2. Last-10-digit phone match (highest accuracy)
  const actPhone = cleanPhone(activation.owner_phone);
  if (actPhone.length >= 10) {
    const byPhone = shops.find((s) => {
      const sp = cleanPhone(s.phone);
      const op = cleanPhone(s.owner?.phone);
      const bp = cleanPhone(s.bookingPreferences?.aiCallPhone);
      return sp === actPhone || op === actPhone || bp === actPhone;
    });
    if (byPhone) return byPhone;
  }

  // 3. Exact normalized full shop name
  const actNorm = normalizeText(activation.shop_name);
  if (actNorm) {
    const byExactName = shops.find((s) => normalizeText(s.name) === actNorm);
    if (byExactName) return byExactName;

    // 4. Meaningful non-generic token match (prevents "Z Men's" colliding with "A2Z Men's")
    const actTokens = meaningfulTokens(activation.shop_name);
    if (actTokens.length > 0) {
      let bestMatch = null;
      let bestScore = 0;
      for (const s of shops) {
        const sTokens = meaningfulTokens(s.name);
        if (sTokens.length === 0) continue;
        const shared = actTokens.filter((t) => sTokens.includes(t));
        if (shared.length === 0) continue;
        const score = shared.length / Math.max(actTokens.length, sTokens.length);
        if (score >= 0.75 && score > bestScore) {
          bestScore = score;
          bestMatch = s;
        }
      }
      if (bestMatch) return bestMatch;
    }
  }

  return null;
}

function scoreAndFilterAreaShops(shops, areaSignals) {
  if (!Array.isArray(shops) || shops.length === 0) {
    return { items: [], exactCount: 0 };
  }
  const { primaryArea, city, state } = areaSignals;
  const normPrimary = normalizeText(primaryArea);
  const normCity = normalizeText(city);
  const normState = normalizeText(state);

  const scored = shops.map((shop) => {
    const addrArea = normalizeText(shop.address?.area);
    const addrCity = normalizeText(shop.address?.city);
    const addrStreet = normalizeText(shop.address?.street);
    const addrFull = normalizeText(shop.address?.fullAddress);
    const addrState = normalizeText(shop.address?.state);

    let tier = 3; // 0 = exact area/town, 1 = city, 2 = state/all
    if (normPrimary && normPrimary !== 'your city') {
      if (
        addrArea.includes(normPrimary) ||
        normPrimary.includes(addrArea && addrArea.length > 2 ? addrArea : '__none__') ||
        addrCity.includes(normPrimary) ||
        addrStreet.includes(normPrimary) ||
        addrFull.includes(normPrimary)
      ) {
        tier = 0;
      } else if (
        normCity &&
        (addrCity.includes(normCity) || addrArea.includes(normCity) || addrFull.includes(normCity))
      ) {
        tier = 1;
      } else if (normState && addrState.includes(normState)) {
        tier = 2;
      }
    } else if (normCity) {
      if (addrCity.includes(normCity) || addrArea.includes(normCity)) {
        tier = 0;
      } else if (normState && addrState.includes(normState)) {
        tier = 2;
      }
    }

    const hasPhoto = getShopImages(shop).length > 0 ? 1 : 0;
    const ratingVal = Number(shop.rating?.average || 0);
    const bookingsVal = Number(shop.totalBookings || 0);

    return { shop, tier, hasPhoto, ratingVal, bookingsVal };
  });

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.hasPhoto !== b.hasPhoto) return b.hasPhoto - a.hasPhoto;
    if (a.ratingVal !== b.ratingVal) return b.ratingVal - a.ratingVal;
    return b.bookingsVal - a.bookingsVal;
  });

  const exactMatches = scored.filter((item) => item.tier <= 1);
  if (exactMatches.length > 0) {
    return {
      items: exactMatches.map((i) => ({ ...i.shop, _matchTier: i.tier })),
      exactCount: exactMatches.length,
    };
  }

  // If no shop is pinned directly in that exact street/landmark yet, show verified salons in the region
  return {
    items: scored.map((i) => ({ ...i.shop, _matchTier: i.tier })),
    exactCount: 0,
  };
}

// ═══════════════════════════════════════════════════════════════════
// MAIN EXPORT
// ═══════════════════════════════════════════════════════════════════
export default function Page() {
  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={<PageSkeleton mode="shop" />}>
        <QrLandingExperience />
      </Suspense>
    </MotionConfig>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN QR EXPERIENCE CONTROLLER
// ═══════════════════════════════════════════════════════════════════
function QrLandingExperience() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const qrId = (searchParams.get('qr') || '').trim();
  const explicitShopId = (
    searchParams.get('shop') ||
    searchParams.get('shopId') ||
    searchParams.get('id') ||
    ''
  ).trim();
  const explicitArea = (searchParams.get('area') || '').trim();
  const rawLoc = (
    searchParams.get('town') ||
    searchParams.get('city') ||
    searchParams.get('loc') ||
    searchParams.get('location') ||
    ''
  ).trim();
  const sidParam = (searchParams.get('sid') || '').trim();

  const [sessionId, setSessionId] = useState('');
  const [platform, setPlatform] = useState('other');
  const [scrolled, setScrolled] = useState(false);

  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('loading'); // 'shop' | 'area'
  const [activeShop, setActiveShop] = useState(null);
  const [activeBarbers, setActiveBarbers] = useState([]);
  const [activeActivation, setActiveActivation] = useState(null);
  const [areaTitle, setAreaTitle] = useState('Your City');
  const [areaShops, setAreaShops] = useState([]);
  const [areaExactCount, setAreaExactCount] = useState(0);
  const [fromAreaView, setFromAreaView] = useState(false);

  const trackedPageView = useRef(false);

  useEffect(() => {
    setSessionId(sidParam || makeSessionId());
    setPlatform(detectPlatform());
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [sidParam]);

  // Platform-aware store links
  const storeLinks = useMemo(() => {
    const customerPrimary =
      platform === 'ios'
        ? CUSTOMER_IOS_APP_URL
        : platform === 'android'
        ? CUSTOMER_PLAY_APP_URL
        : CUSTOMER_PLAY_WEB_URL;

    const businessPrimary =
      platform === 'ios'
        ? BUSINESS_IOS_APP_URL
        : platform === 'android'
        ? BUSINESS_PLAY_APP_URL
        : BUSINESS_PLAY_WEB_URL;

    return {
      customerPrimary,
      businessPrimary,
      playWeb: CUSTOMER_PLAY_WEB_URL,
      appStore: CUSTOMER_IOS_APP_URL,
    };
  }, [platform]);

  const trackEvent = useCallback(
    (event, detail = null) => {
      try {
        fetch('/api/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event,
            qr_id: qrId || explicitShopId || explicitArea || null,
            session_id: sessionId || null,
            event_detail: detail,
          }),
          keepalive: true,
        }).catch(() => {});
      } catch (e) {}
    },
    [qrId, explicitShopId, explicitArea, sessionId]
  );

  useEffect(() => {
    if (!sessionId || trackedPageView.current) return;
    trackedPageView.current = true;
    trackEvent('page_view', {
      qr: qrId || null,
      shop: explicitShopId || null,
      area: explicitArea || rawLoc || null,
    });
  }, [sessionId, trackEvent, qrId, explicitShopId, explicitArea, rawLoc]);

  // Primary data loader: resolves QR code -> Shop OR Area, or direct ?shop / ?area
  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      setLoading(true);
      try {
        const shouldFetchQr = Boolean(qrId && qrId !== 'unknown' && !explicitShopId);
        const [activateRes, locationRes, shopsListRes, directShopRes, directBarbersRes] =
          await Promise.all([
            shouldFetchQr
              ? fetch(`/api/qr/activate?code=${encodeURIComponent(qrId)}`)
                  .then((r) => r.json())
                  .catch(() => null)
              : Promise.resolve(null),
            shouldFetchQr
              ? fetch(`/api/qr/location?qr=${encodeURIComponent(qrId)}`)
                  .then((r) => r.json())
                  .catch(() => null)
              : Promise.resolve(null),
            !explicitShopId
              ? fetch(`${API_URL}/shops`)
                  .then((r) => r.json())
                  .catch(() => null)
              : Promise.resolve(null),
            explicitShopId
              ? fetch(`${API_URL}/shops/${encodeURIComponent(explicitShopId)}`)
                  .then((r) => r.json())
                  .catch(() => null)
              : Promise.resolve(null),
            explicitShopId
              ? fetch(`${API_URL}/shops/${encodeURIComponent(explicitShopId)}/barbers`)
                  .then((r) => r.json())
                  .catch(() => null)
              : Promise.resolve(null),
          ]);

        if (cancelled) return;

        // ─── CASE 1: Direct ?shop=<id> ────────────────────────────
        if (explicitShopId && directShopRes?.success && directShopRes?.shop) {
          setActiveShop(directShopRes.shop);
          setActiveBarbers(directBarbersRes?.barbers || []);
          setActiveActivation(null);
          setMode('shop');
          setLoading(false);
          return;
        }

        const allShops = Array.isArray(shopsListRes?.shops) ? shopsListRes.shops : [];
        const activation = activateRes?.activation || null;
        setActiveActivation(activation);

        // Determine if QR belongs to a specific salon/barber shop (exclude kirana/medical/restaurant area placements unless matched to a registered salon)
        const matchedShop = !explicitArea ? matchActivationToShop(activation, allShops) : null;
        const isSalonQr =
          !explicitArea &&
          Boolean(
            activation &&
              (SALON_LOCATION_TYPES.has(activation.location_type) ||
                (!activation.location_type && activation.shop_name) ||
                matchedShop)
          );

        // ─── CASE 2: Shop-Specific QR ─────────────────────────────
        if (isSalonQr) {
          if (matchedShop) {
            // Fetch live detail + barbers for freshest currentWaitingCount & ratings
            const [detailRes, barbersRes] = await Promise.all([
              fetch(`${API_URL}/shops/${matchedShop._id}`)
                .then((r) => r.json())
                .catch(() => null),
              fetch(`${API_URL}/shops/${matchedShop._id}/barbers`)
                .then((r) => r.json())
                .catch(() => null),
            ]);
            if (cancelled) return;

            setActiveShop(detailRes?.success && detailRes?.shop ? detailRes.shop : matchedShop);
            setActiveBarbers(barbersRes?.barbers || []);
          } else {
            // Registered in qr_activations but not yet onboarded to shops collection
            const fallbackShop = {
              _id: `qr_${qrId}`,
              name: activation.shop_name || 'Partner Salon',
              owner: { name: activation.owner_name || 'Master Barber' },
              address: {
                area: activation.location?.area || activation.location?.town || '',
                city: activation.location?.city || '',
                state: activation.location?.state || '',
                landmark: activation.location?.landmark || '',
              },
              photos: [],
              rating: { average: 0, totalReviews: 0 },
              currentWaitingCount: 0,
              liveQueue: { isOpen: true, waitingCount: 0, currentWaitingCount: 0, estimatedWait: 0 },
              services: [],
              _isActivationOnly: true,
            };
            setActiveShop(fallbackShop);
            setActiveBarbers([]);
          }
          setFromAreaView(false);
          setMode('shop');
          setLoading(false);
          return;
        }

        // ─── CASE 3: Area-Specific QR or Discovery Mode ───────────
        const decodedRawLoc = rawLoc ? decodeURIComponent(rawLoc) : '';
        const cleanRawLoc =
          decodedRawLoc && decodedRawLoc !== 'आपके शहर' ? decodedRawLoc : '';

        const actLoc = activation?.location || {};
        const resolvedArea =
          explicitArea ||
          actLoc.area ||
          actLoc.town ||
          locationRes?.area ||
          locationRes?.town ||
          actLoc.city ||
          locationRes?.city ||
          cleanRawLoc ||
          actLoc.state ||
          'Your City';

        const { items, exactCount } = scoreAndFilterAreaShops(allShops, {
          primaryArea: resolvedArea,
          city: actLoc.city || locationRes?.city || cleanRawLoc,
          state: actLoc.state || locationRes?.state || '',
        });

        setAreaTitle(resolvedArea);
        setAreaShops(items);
        setAreaExactCount(exactCount);
        setMode('area');
      } catch (err) {
        console.error('[QR Landing] load error:', err);
        setMode('area');
        setAreaTitle(explicitArea || rawLoc || 'Your City');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadData();
    return () => {
      cancelled = true;
    };
  }, [qrId, explicitShopId, explicitArea, rawLoc]);

  // Silent background polling for live queue count every 25s in Shop view
  useEffect(() => {
    if (mode !== 'shop' || !activeShop?._id || String(activeShop._id).startsWith('qr_')) {
      return;
    }
    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch(`${API_URL}/shops/${activeShop._id}`);
        const data = await res.json();
        if (data?.success && data?.shop) {
          setActiveShop(data.shop);
        }
      } catch (_) {}
    }, 25000);
    return () => clearInterval(interval);
  }, [mode, activeShop?._id]);

  // Switch from Area Grid to a selected Shop Card seamlessly
  const handleSelectShopFromArea = useCallback(
    async (shop) => {
      setFromAreaView(true);
      setActiveShop(shop);
      setActiveBarbers([]);
      setMode('shop');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      trackEvent('area_shop_preview', { shopId: shop._id, shopName: shop.name });

      try {
        const [detailRes, barbersRes] = await Promise.all([
          fetch(`${API_URL}/shops/${shop._id}`).then((r) => r.json()).catch(() => null),
          fetch(`${API_URL}/shops/${shop._id}/barbers`).then((r) => r.json()).catch(() => null),
        ]);
        if (detailRes?.success && detailRes?.shop) {
          setActiveShop(detailRes.shop);
        }
        if (barbersRes?.barbers) {
          setActiveBarbers(barbersRes.barbers);
        }
      } catch (_) {}
    },
    [trackEvent]
  );

  const handleBackToArea = useCallback(() => {
    if (areaShops.length > 0) {
      setMode('area');
      setFromAreaView(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else {
      router.push('/get');
    }
  }, [areaShops.length, router]);

  const handleCustomerDownload = useCallback(
    (meta = {}) => {
      trackEvent('customer_download_click', {
        platform,
        shopId: activeShop?._id || meta.shopId || null,
        area: areaTitle || null,
      });
    },
    [trackEvent, platform, activeShop?._id, areaTitle]
  );

  const handleBusinessDownload = useCallback(() => {
    trackEvent('business_download_click', { platform });
  }, [trackEvent, platform]);

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="true" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700;800&display=swap"
      />

      <div
        style={{
          fontFamily:
            "'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Noto Sans Devanagari', sans-serif",
        }}
        className="min-h-screen bg-[#09090B] text-white antialiased overflow-x-hidden selection:bg-emerald-500/30 selection:text-white"
      >
        {/* Subtle ambient Apple/Obsidian atmospheric lighting */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[720px] h-[420px] bg-emerald-500/[0.08] rounded-full blur-[120px]" />
          <div className="absolute top-1/3 -right-32 w-[420px] h-[420px] bg-[#E63946]/[0.07] rounded-full blur-[130px]" />
        </div>

        <HeaderBar
          scrolled={scrolled}
          downloadUrl={storeLinks.customerPrimary}
          onDownload={handleCustomerDownload}
        />

        <main className="relative z-10 pt-20 pb-28 sm:pb-16">
          <AnimatePresence mode="wait">
            {loading ? (
              <motion.div
                key="skeleton"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                <PageSkeleton mode={explicitArea ? 'area' : 'shop'} />
              </motion.div>
            ) : mode === 'shop' && activeShop ? (
              <motion.div
                key={`shop-${activeShop._id}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <ShopLandingView
                  shop={activeShop}
                  barbers={activeBarbers}
                  activation={activeActivation}
                  platform={platform}
                  storeLinks={storeLinks}
                  onDownload={handleCustomerDownload}
                  showBack={fromAreaView && areaShops.length > 0}
                  areaTitle={areaTitle}
                  onBack={handleBackToArea}
                />
              </motion.div>
            ) : (
              <motion.div
                key={`area-${areaTitle}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <AreaLandingView
                  areaTitle={areaTitle}
                  shops={areaShops}
                  exactCount={areaExactCount}
                  platform={platform}
                  storeLinks={storeLinks}
                  onDownload={handleCustomerDownload}
                  onViewShop={handleSelectShopFromArea}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <BarberPartnerBanner
            businessUrl={storeLinks.businessPrimary}
            onDownload={handleBusinessDownload}
          />

          <FooterBar />
        </main>

        {/* Mobile Sticky Blinkit-Style Quick Action Bar */}
        {!loading && (
          <StickyMobileCTA
            mode={mode}
            shop={activeShop}
            areaTitle={areaTitle}
            platform={platform}
            downloadUrl={storeLinks.customerPrimary}
            onDownload={handleCustomerDownload}
          />
        )}
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TASK 1: SLEEK STICKY GLASSMORPHIC HEADER & LOGO
// ═══════════════════════════════════════════════════════════════════
function HeaderBar({ scrolled, downloadUrl, onDownload }) {
  const [logoError, setLogoError] = useState(false);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 backdrop-blur-2xl border-b ${
        scrolled
          ? 'bg-[#09090B]/88 border-white/[0.1] shadow-[0_10px_36px_rgba(0,0,0,0.55)]'
          : 'bg-[#09090B]/65 border-white/[0.06]'
      }`}
    >
      <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#EF233C] via-[#E63946] to-[#B01824] p-1.5 flex items-center justify-center shadow-[0_6px_18px_rgba(230,57,70,0.45)] border border-white/20 shrink-0">
            {!logoError ? (
              <img
                src="/quttr-logo.png"
                alt="QUTTR Logo"
                className="w-full h-full object-contain"
                onError={() => setLogoError(true)}
              />
            ) : (
              <Scissors className="w-5 h-5 text-white" />
            )}
          </div>
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[18px] font-black tracking-[-0.03em] text-white">
                QUTTR<span className="text-[#FFD700]">.</span>
              </span>
            </div>
            <span className="text-[10px] font-semibold text-white/55 tracking-[0.14em] uppercase block truncate">
              Smart Salon Booking
            </span>
          </div>
        </div>

        <motion.a
          href={downloadUrl}
          onClick={() => onDownload({ source: 'header' })}
          target={downloadUrl.startsWith('http') ? '_blank' : undefined}
          rel={downloadUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
          whileHover={{ scale: 1.04, y: -1 }}
          whileTap={{ scale: 0.95 }}
          transition={{ type: 'spring', stiffness: 450, damping: 24 }}
          className="inline-flex items-center gap-1.5 bg-gradient-to-r from-[#0C9D26] to-[#09801E] hover:from-[#10B52E] hover:to-[#0A8E22] text-white text-xs sm:text-[13px] font-extrabold px-4 py-2 rounded-full shadow-[0_6px_20px_rgba(12,157,38,0.4)] border border-emerald-300/30 transition-all shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Get App</span>
        </motion.a>
      </div>
    </header>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TASK 2: PREMIUM SHOP-SPECIFIC QR VIEW (APPLE / BLINKIT STYLE)
// ═══════════════════════════════════════════════════════════════════
function ShopLandingView({
  shop,
  barbers,
  activation,
  platform,
  storeLinks,
  onDownload,
  showBack = false,
  areaTitle = '',
  onBack,
}) {
  const images = useMemo(() => getShopImages(shop), [shop]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setImgFailed(false);
  }, [shop?._id]);

  const waitingCount = getWaitingCount(shop);
  const ratingInfo = getRatingInfo(shop);
  const locationLabel = formatShopLocation(shop, activation);
  const avgServiceTime = shop?.queueSettings?.avgServiceTime || 20;
  const estWaitMinutes =
    shop?.liveQueue?.estimatedWait ||
    (waitingCount > 0 ? waitingCount * avgServiceTime : 0);

  const barberDisplayName = useMemo(() => {
    if (Array.isArray(barbers) && barbers.length > 0) {
      return barbers
        .slice(0, 2)
        .map((b) => b.name)
        .filter(Boolean)
        .join(' · ');
    }
    if (shop?.owner?.name) return shop.owner.name;
    if (activation?.owner_name) return activation.owner_name;
    return 'Senior Stylist';
  }, [barbers, shop?.owner?.name, activation?.owner_name]);

  const approvedServices = useMemo(() => {
    const raw = Array.isArray(shop?.services) ? shop.services : [];
    return raw
      .filter((s) => s && s.isAvailable !== false && (!s.approvalStatus || s.approvalStatus === 'approved'))
      .slice(0, 4);
  }, [shop?.services]);

  const currentHeroPhoto = !imgFailed ? images[activePhotoIdx] : null;
  const detectedLabel =
    platform === 'ios'
      ? 'Ready for iPhone · App Store'
      : platform === 'android'
      ? 'Instant Install · Google Play'
      : 'Available on Android & iOS';

  return (
    <section className="max-w-xl mx-auto px-4 pt-1 pb-8 space-y-3">
      {showBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] px-3.5 py-2 rounded-full transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Back to salons in {areaTitle}</span>
        </button>
      )}
      {/* Main Apple-style Showcase Card */}
      <div className="rounded-[28px] bg-[#121216] border border-white/[0.08] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
        {/* HERO IMAGE WITH FRAMER-MOTION SCALE + GLASSMORPHIC GRADIENT OVERLAY */}
        <div className="relative h-[300px] sm:h-[360px] w-full overflow-hidden bg-[#18181D]">
          {currentHeroPhoto ? (
            <motion.img
              key={currentHeroPhoto}
              src={currentHeroPhoto}
              alt={shop.name}
              initial={{ opacity: 0, scale: 1.08 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              onError={() => {
                if (activePhotoIdx + 1 < images.length) {
                  setActivePhotoIdx((idx) => idx + 1);
                } else {
                  setImgFailed(true);
                }
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <motion.div
              initial={{ opacity: 0, scale: 1.06 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1C1917] via-[#131318] to-[#0D0D12] relative"
            >
              <div className="w-20 h-20 rounded-3xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center mb-3 backdrop-blur-md">
                <Scissors className="w-9 h-9 text-[#FFD700]" />
              </div>
              <span className="text-xs font-semibold tracking-widest uppercase text-white/45">
                {shop.name}
              </span>
            </motion.div>
          )}

          {/* Glassmorphic gradient overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#121216] via-[#121216]/45 to-black/30 pointer-events-none" />

          {/* Top Floating Pills: Verified & Photo Switcher */}
          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur-xl border border-white/15 text-[11px] font-semibold text-white/95">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>{shop.isVerified ? 'QUTTR Verified Salon' : 'QUTTR Partner'}</span>
            </div>

            {ratingInfo.hasReviews ? (
              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-xl border border-[#FFD700]/30 text-xs font-bold text-[#FFD700]">
                <Star className="w-3.5 h-3.5 fill-[#FFD700] text-[#FFD700]" />
                <span>{ratingInfo.average}</span>
                <span className="text-white/60 font-medium text-[11px]">
                  ({ratingInfo.count})
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-xl border border-white/15 text-[11px] font-semibold text-white/85">
                <Sparkles className="w-3 h-3 text-[#FFD700]" />
                <span>Featured</span>
              </div>
            )}
          </div>

          {/* Multi-photo indicator dots */}
          {images.length > 1 && (
            <div className="absolute bottom-4 right-4 flex items-center gap-1.5 bg-black/45 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10">
              {images.slice(0, 5).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setImgFailed(false);
                    setActivePhotoIdx(idx);
                  }}
                  aria-label={`View photo ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activePhotoIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                  }`}
                />
              ))}
            </div>
          )}

          {/* LIVE QUEUE BADGE ON HERO BOTTOM-LEFT */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="absolute bottom-4 left-4"
          >
            {waitingCount === 0 ? (
              <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-[#072613]/90 backdrop-blur-xl border border-emerald-400/45 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                </span>
                <span className="text-xs sm:text-[13px] font-bold text-emerald-100 tracking-tight">
                  No Wait Right Now!
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-[#271805]/90 backdrop-blur-xl border border-amber-400/45 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-400" />
                </span>
                <span className="text-xs sm:text-[13px] font-bold text-amber-100 tracking-tight">
                  Live: {waitingCount} {waitingCount === 1 ? 'person' : 'people'} ahead
                </span>
              </div>
            )}
          </motion.div>
        </div>

        {/* CONTENT BODY */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="p-5 sm:p-7 space-y-5"
        >
          {/* Apple-Style Shop Name + Metadata */}
          <div className="space-y-3">
            <h1 className="text-[28px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.12] text-white">
              {shop.name}
            </h1>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {/* Barber Name */}
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                <div className="w-8 h-8 rounded-lg bg-[#FFD700]/15 flex items-center justify-center shrink-0">
                  <Scissors className="w-4 h-4 text-[#FFD700]" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                    Barber / Stylist
                  </p>
                  <p className="text-sm font-semibold text-white truncate">
                    {barberDisplayName}
                  </p>
                </div>
              </div>

              {/* Location */}
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">
                    Location
                  </p>
                  <p className="text-sm font-semibold text-white truncate">
                    {locationLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* Secondary Live Stats Row */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/75 pt-0.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04]">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                {estWaitMinutes > 0
                  ? `Est. wait ~${estWaitMinutes} mins`
                  : 'No waiting · Immediate chair'}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04]">
                <Star className="w-3.5 h-3.5 fill-[#FFD700] text-[#FFD700]" />
                {ratingInfo.hasReviews
                  ? `${ratingInfo.average} (${ratingInfo.count} ${
                      ratingInfo.count === 1 ? 'review' : 'reviews'
                    })`
                  : 'Verified QUTTR Salon'}
              </span>
            </div>
          </div>

          {/* Real Services Menu Preview (when shop has services) */}
          {approvedServices.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-white/50">
                  Popular Services
                </p>
                <span className="text-[11px] font-medium text-emerald-400">
                  Book in 15 sec on app
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {approvedServices.map((svc, idx) => (
                  <div
                    key={svc._id || idx}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                  >
                    <span className="text-xs sm:text-[13px] font-semibold text-white/90 truncate capitalize">
                      {svc.name}
                    </span>
                    <span className="text-xs sm:text-[13px] font-bold text-[#FFD700] shrink-0">
                      ₹{svc.price}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* BLINKIT-STYLE PRIMARY DOWNLOAD CTA WITH SPRING ANIMATION */}
          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-white/55 px-1">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                {detectedLabel}
              </span>
              <span className="font-semibold text-white/75">Free Download</span>
            </div>

            <motion.a
              href={storeLinks.customerPrimary}
              onClick={() => onDownload({ shopId: shop._id, shopName: shop.name })}
              target={storeLinks.customerPrimary.startsWith('http') ? '_blank' : undefined}
              rel={storeLinks.customerPrimary.startsWith('http') ? 'noopener noreferrer' : undefined}
              whileHover={{ scale: 1.02, y: -2 }}
              whileTap={{ scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
              className="group relative flex items-center justify-between w-full px-5 py-4 rounded-2xl bg-gradient-to-r from-[#0A8720] via-[#0B9824] to-[#08771C] text-white shadow-[0_14px_34px_-6px_rgba(11,152,36,0.55)] border border-emerald-300/25 overflow-hidden"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Download className="w-5 h-5 text-white" />
                </div>
                <div className="text-left">
                  <span className="block text-[16px] sm:text-[17px] font-extrabold tracking-tight leading-tight">
                    Download QUTTR App
                  </span>
                  <span className="block text-[11px] sm:text-xs font-medium text-emerald-100/90 mt-0.5">
                    Join {shop.name.slice(0, 22)}
                    {shop.name.length > 22 ? '…' : ''} live queue now
                  </span>
                </div>
              </div>
              <ArrowUpRight className="w-5 h-5 text-white/90 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform shrink-0" />
            </motion.a>

            {/* Official Store Badges */}
            <StoreBadgesRow
              platform={platform}
              playUrl={platform === 'android' ? storeLinks.customerPrimary : storeLinks.playWeb}
              iosUrl={storeLinks.appStore}
              onDownload={onDownload}
            />
          </div>
        </motion.div>
      </div>

      {/* Concise 3-Benefit Row */}
      <div className="grid grid-cols-3 gap-2.5 mt-4">
        {[
          { icon: Clock, title: 'Live Queue', sub: 'Real-time turns' },
          { icon: Scissors, title: 'Your Barber', sub: 'Pick favourite' },
          { icon: CheckCircle2, title: 'Zero Waiting', sub: 'Walk in fresh' },
        ].map((item, idx) => (
          <div
            key={idx}
            className="p-3 rounded-2xl bg-[#121216] border border-white/[0.06] text-center"
          >
            <item.icon className="w-4 h-4 text-emerald-400 mx-auto mb-1.5" />
            <p className="text-xs font-bold text-white">{item.title}</p>
            <p className="text-[10px] text-white/50 mt-0.5">{item.sub}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════════
// TASK 3: AREA-SPECIFIC QR PAGE (STAGGERED BLINKIT GRID)
// ═══════════════════════════════════════════════════════════════════
const gridContainerVariants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.06,
    },
  },
};

const cardItemVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.45,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

function AreaLandingView({
  areaTitle,
  shops,
  exactCount,
  platform,
  storeLinks,
  onDownload,
  onViewShop,
}) {
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'short_wait' | 'top_rated'

  const filteredShops = useMemo(() => {
    const list = [...shops];
    if (filterMode === 'short_wait') {
      return list.sort((a, b) => getWaitingCount(a) - getWaitingCount(b));
    }
    if (filterMode === 'top_rated') {
      return list.sort(
        (a, b) => Number(b.rating?.average || 0) - Number(a.rating?.average || 0)
      );
    }
    return list;
  }, [shops, filterMode]);

  const featurePills = [
    '⚡ Zero Wait Time',
    '🤖 AI Booking Confirmation',
    '🟢 Live Queue Tracking',
  ];

  const sortOptions = [
    { id: 'all', label: 'Recommended' },
    { id: 'short_wait', label: 'Shortest Wait' },
    { id: 'top_rated', label: 'Top Rated' },
  ];

  return (
    <section className="max-w-5xl mx-auto px-4 pt-2 pb-10 space-y-6">
      {/* Apple-Style Hero Copywriting + Feature Pills + iOS Segmented Controls */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-[28px] bg-gradient-to-br from-[#14141A] via-[#101015] to-[#0B0B0F] border border-white/[0.08] p-5 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-semibold">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
              <span>
                {exactCount > 0
                  ? `${exactCount} Salons Live in ${areaTitle}`
                  : `${shops.length} Verified Salons Near ${areaTitle}`}
              </span>
            </div>

            <h1 className="text-[30px] sm:text-[44px] md:text-[52px] font-extrabold tracking-[-0.03em] leading-[1.06] text-white">
              Skip the Wait.{' '}
              <span className="text-[#FFD700] block sm:inline">Get a Haircut.</span>
            </h1>

            <p className="text-sm sm:text-[16px] text-white/75 max-w-2xl leading-relaxed font-medium">
              QUTTR is India&apos;s smartest salon booking app. Track live queues, get
              instant AI booking confirmation, and walk in exactly when it&apos;s your turn.
            </p>

            {/* 3 Animated Feature Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {featurePills.map((pill, idx) => (
                <motion.span
                  key={pill}
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{
                    delay: 0.12 + idx * 0.08,
                    duration: 0.4,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  whileHover={{ y: -2, scale: 1.03 }}
                  className="inline-flex items-center px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-white/90 shadow-[0_4px_12px_rgba(0,0,0,0.25)] backdrop-blur-md"
                >
                  {pill}
                </motion.span>
              ))}
            </div>
          </div>

          <div className="shrink-0 w-full md:w-auto flex flex-col gap-2.5">
            <motion.a
              href={storeLinks.customerPrimary}
              onClick={() => onDownload({ area: areaTitle })}
              target={storeLinks.customerPrimary.startsWith('http') ? '_blank' : undefined}
              rel={storeLinks.customerPrimary.startsWith('http') ? 'noopener noreferrer' : undefined}
              whileHover={{ scale: 1.02, y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
              className="inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-2xl bg-gradient-to-r from-[#0A8720] to-[#0C9D26] text-white font-extrabold text-sm sm:text-base shadow-[0_12px_30px_rgba(12,157,38,0.45)] border border-emerald-300/25 w-full md:w-auto"
            >
              <Download className="w-4 h-4" />
              <span>Download QUTTR App</span>
            </motion.a>
          </div>
        </div>

        {/* Store Badges + Modern iOS Segmented Controls */}
        <div className="mt-6 pt-5 border-t border-white/[0.08] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1 md:pb-0">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-white/50 shrink-0">
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </span>
            <div
              role="tablist"
              aria-label="Sort salons"
              className="inline-flex items-center p-1 rounded-2xl bg-white/[0.06] border border-white/[0.09] backdrop-blur-xl"
            >
              {sortOptions.map((chip) => {
                const active = filterMode === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterMode(chip.id)}
                    className={`relative px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 ${
                      active ? 'text-[#09090B]' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="ios-sort-pill"
                        transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-white shadow-[0_2px_10px_rgba(0,0,0,0.28)]"
                      />
                    )}
                    <span className="relative z-10">{chip.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <StoreBadgesRow
            compact
            platform={platform}
            playUrl={platform === 'android' ? storeLinks.customerPrimary : storeLinks.playWeb}
            iosUrl={storeLinks.appStore}
            onDownload={onDownload}
          />
        </div>
      </motion.div>

      {exactCount === 0 && shops.length > 0 && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] text-xs text-white/65">
          <MapPin className="w-3.5 h-3.5 text-[#FFD700] shrink-0" />
          <span>
            Showing top verified QUTTR salons across nearby hubs near{' '}
            <strong className="text-white">{areaTitle}</strong>.
          </span>
        </div>
      )}

      {/* BLINKIT-STYLE STAGGERED SALON GRID */}
      {filteredShops.length > 0 ? (
        <motion.div
          variants={gridContainerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.05 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5"
        >
          {filteredShops.map((shop) => (
            <AreaShopCard
              key={shop._id}
              shop={shop}
              storeLinks={storeLinks}
              onViewShop={() => onViewShop(shop)}
              onBookNow={() => onDownload({ shopId: shop._id, shopName: shop.name })}
            />
          ))}
        </motion.div>
      ) : (
        <div className="p-10 rounded-3xl bg-[#121216] border border-white/[0.07] text-center space-y-4">
          <Scissors className="w-10 h-10 text-[#FFD700] mx-auto" />
          <h2 className="text-lg font-bold text-white">
            Salons opening soon in {areaTitle}
          </h2>
          <p className="text-sm text-white/60 max-w-md mx-auto">
            Download QUTTR App to discover nearby barbers and book without waiting in line.
          </p>
        </div>
      )}
    </section>
  );
}

function AreaShopCard({ shop, storeLinks, onViewShop, onBookNow }) {
  const images = getShopImages(shop);
  const [imgErr, setImgErr] = useState(false);
  const heroImg = !imgErr ? images[0] : null;
  const waitingCount = getWaitingCount(shop);
  const ratingInfo = getRatingInfo(shop);
  const startPrice = getStartingPrice(shop);
  const areaLabel = formatShopLocation(shop, null);

  return (
    <motion.article
      variants={cardItemVariants}
      whileHover={{ y: -5, boxShadow: '0 22px 44px -12px rgba(0, 0, 0, 0.7)' }}
      className="group rounded-2xl bg-[#121216] border border-white/[0.08] hover:border-white/[0.16] overflow-hidden flex flex-col transition-colors"
    >
      {/* Card Photo */}
      <button
        type="button"
        onClick={onViewShop}
        className="relative aspect-[16/10] w-full overflow-hidden bg-[#18181D] text-left focus:outline-none"
      >
        {heroImg ? (
          <img
            src={heroImg}
            alt={shop.name}
            loading="lazy"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.08]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1A181D] to-[#101014] transition-transform duration-500 ease-out group-hover:scale-[1.04]">
            <Scissors className="w-8 h-8 text-[#FFD700]/80 mb-1.5" />
            <span className="text-[11px] font-semibold text-white/45 px-4 text-center line-clamp-1">
              {shop.name}
            </span>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />

        {/* Live queue overlay badge: Green "No Wait Right Now!" vs Amber "X people ahead" */}
        {waitingCount === 0 ? (
          <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#062814]/85 backdrop-blur-md border border-emerald-400/50 text-[11px] font-bold text-emerald-100 shadow-[0_4px_12px_rgba(0,0,0,0.35)]">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-85" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            <span>No Wait Right Now!</span>
          </div>
        ) : (
          <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#271805]/85 backdrop-blur-md border border-amber-400/50 text-[11px] font-bold text-amber-100 shadow-[0_4px_12px_rgba(0,0,0,0.35)]">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-85" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
            </span>
            <span>
              {waitingCount} {waitingCount === 1 ? 'person' : 'people'} ahead
            </span>
          </div>
        )}

        {/* Rating badge */}
        <div className="absolute top-3 right-3 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] font-bold text-white">
          <Star className="w-3 h-3 fill-[#FFD700] text-[#FFD700]" />
          <span>{ratingInfo.hasReviews ? ratingInfo.average : 'New'}</span>
        </div>
      </button>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onViewShop}
            className="text-left w-full focus:outline-none"
          >
            <h3 className="text-[17px] font-bold tracking-tight text-white group-hover:text-[#FFD700] transition-colors line-clamp-1">
              {shop.name}
            </h3>
          </button>

          <div className="flex items-center justify-between text-xs text-white/60 gap-2">
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{areaLabel}</span>
            </span>
            {startPrice && (
              <span className="font-semibold text-white/85 shrink-0">
                From ₹{startPrice}
              </span>
            )}
          </div>
        </div>

        {/* Blinkit Card Action Row */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onViewShop}
            className="px-3 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-bold text-white transition-colors"
          >
            View
          </button>

          <motion.a
            href={storeLinks.customerPrimary}
            onClick={onBookNow}
            target={storeLinks.customerPrimary.startsWith('http') ? '_blank' : undefined}
            rel={storeLinks.customerPrimary.startsWith('http') ? 'noopener noreferrer' : undefined}
            whileTap={{ scale: 0.96 }}
            className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl bg-[#0A8720] hover:bg-[#0C9D26] text-xs font-bold text-white shadow-[0_6px_16px_rgba(12,131,31,0.3)] transition-colors"
          >
            <span>Book Now</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </motion.a>
        </div>
      </div>
    </motion.article>
  );
}

// ═══════════════════════════════════════════════════════════════════
// UX POLISH: OFFICIAL GOOGLE PLAY & APPLE APP STORE BADGES
// ═══════════════════════════════════════════════════════════════════
function StoreBadgesRow({ platform, playUrl, iosUrl, onDownload, compact = false }) {
  return (
    <div
      className={`flex items-center gap-2.5 ${
        compact ? 'justify-start sm:justify-end' : 'justify-center'
      }`}
    >
      {/* Google Play Official Vector Badge */}
      <motion.a
        href={playUrl}
        onClick={() => onDownload({ store: 'google_play' })}
        target={playUrl.startsWith('http') ? '_blank' : undefined}
        rel={playUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.97 }}
        className={`flex items-center gap-2.5 bg-black hover:bg-zinc-900 border rounded-xl transition-all ${
          compact ? 'px-3 py-1.5' : 'flex-1 justify-center px-3.5 py-2.5'
        } ${
          platform === 'android'
            ? 'border-emerald-400/60 ring-1 ring-emerald-400/30'
            : 'border-white/20'
        }`}
      >
        <svg viewBox="0 0 512 512" className={compact ? 'w-5 h-5' : 'w-6 h-6 shrink-0'}>
          <path fill="#00E676" d="M99 8c-6 3-11 9-13 17v462c2 8 7 14 13 17l188-239L99 8z" />
          <path fill="#00B0FF" d="M99 504c2 4 6 7 10 9l183-176-77-81L99 504z" />
          <path fill="#FFD400" d="M354 256l83-48c11-6 11-22 0-28l-83-48-77 76 77 48z" />
          <path fill="#FF3A44" d="M354 256l-72-72L99 8c-4 2-8 5-10 9l188 239 77 0z" />
        </svg>
        <div className="text-left leading-none">
          <span className="block text-[9px] font-medium uppercase tracking-wider text-white/70">
            GET IT ON
          </span>
          <span className="block text-[13px] font-bold text-white mt-0.5">
            Google Play
          </span>
        </div>
      </motion.a>

      {/* Apple App Store Official Vector Badge */}
      <motion.a
        href={iosUrl}
        onClick={() => onDownload({ store: 'apple_app_store' })}
        target="_blank"
        rel="noopener noreferrer"
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.97 }}
        className={`flex items-center gap-2.5 bg-black hover:bg-zinc-900 border rounded-xl transition-all ${
          compact ? 'px-3 py-1.5' : 'flex-1 justify-center px-3.5 py-2.5'
        } ${
          platform === 'ios'
            ? 'border-emerald-400/60 ring-1 ring-emerald-400/30'
            : 'border-white/20'
        }`}
      >
        <svg viewBox="0 0 384 512" fill="currentColor" className={`${compact ? 'w-5 h-5' : 'w-6 h-6 shrink-0'} text-white`}>
          <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
        </svg>
        <div className="text-left leading-none">
          <span className="block text-[9px] font-medium text-white/70">
            Download on the
          </span>
          <span className="block text-[13px] font-bold text-white mt-0.5">
            App Store
          </span>
        </div>
      </motion.a>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// SHIMMERING SKELETON LOADERS
// ═══════════════════════════════════════════════════════════════════
function PageSkeleton({ mode = 'shop' }) {
  if (mode === 'area') {
    return (
      <div className="max-w-5xl mx-auto px-4 pt-4 pb-12 space-y-6">
        <div className="rounded-[28px] bg-[#121216] border border-white/[0.06] p-6 sm:p-8 space-y-4">
          <div className="skeleton h-6 w-44 rounded-full" />
          <div className="skeleton h-10 w-3/4 rounded-xl" />
          <div className="skeleton h-4 w-2/3 rounded-lg" />
          <div className="skeleton h-12 w-56 rounded-2xl mt-2" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[...Array(6)].map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-[#121216] border border-white/[0.06] overflow-hidden"
            >
              <div className="skeleton aspect-[16/10] w-full rounded-none" />
              <div className="p-4 space-y-3">
                <div className="skeleton h-5 w-3/4 rounded-lg" />
                <div className="skeleton h-3.5 w-1/2 rounded-lg" />
                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <div className="skeleton h-9 rounded-xl" />
                  <div className="skeleton h-9 rounded-xl" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 pt-3 pb-12 space-y-4">
      <div className="rounded-[28px] bg-[#121216] border border-white/[0.06] overflow-hidden">
        <div className="skeleton h-[300px] sm:h-[360px] w-full rounded-none" />
        <div className="p-5 sm:p-7 space-y-4">
          <div className="skeleton h-8 w-4/5 rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="skeleton h-14 rounded-xl" />
            <div className="skeleton h-14 rounded-xl" />
          </div>
          <div className="skeleton h-4 w-2/3 rounded-lg" />
          <div className="skeleton h-14 w-full rounded-2xl mt-2" />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="skeleton h-12 rounded-xl" />
            <div className="skeleton h-12 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MOBILE STICKY BOTTOM CTA & BARBER SECTION
// ═══════════════════════════════════════════════════════════════════
function StickyMobileCTA({ mode, shop, areaTitle, downloadUrl, onDownload }) {
  const label =
    mode === 'shop' && shop
      ? `Book at ${shop.name}`
      : `Explore ${areaTitle} on QUTTR`;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 sm:hidden px-4 py-3 bg-[#09090B]/90 backdrop-blur-2xl border-t border-white/[0.08]">
      <motion.a
        href={downloadUrl}
        onClick={() => onDownload({ source: 'sticky_mobile' })}
        target={downloadUrl.startsWith('http') ? '_blank' : undefined}
        rel={downloadUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
        whileTap={{ scale: 0.97 }}
        className="flex items-center justify-between w-full px-4 py-3 rounded-2xl bg-[#0A8720] text-white shadow-[0_8px_24px_rgba(10,135,32,0.45)]"
      >
        <div className="min-w-0 pr-3">
          <p className="text-[11px] font-medium text-emerald-100 truncate">
            {label}
          </p>
          <p className="text-sm font-extrabold tracking-tight">
            Download QUTTR App
          </p>
        </div>
        <span className="px-3.5 py-1.5 rounded-xl bg-white text-[#086E19] text-xs font-extrabold shrink-0">
          Get App
        </span>
      </motion.a>
    </div>
  );
}

function BarberPartnerBanner({ businessUrl, onDownload }) {
  return (
    <section className="max-w-5xl mx-auto px-4 mt-6">
      <div className="rounded-3xl bg-gradient-to-br from-[#16161C] via-[#121217] to-[#0D0D11] border border-white/[0.1] p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-5 shadow-[0_18px_48px_rgba(0,0,0,0.45)]">
        <div className="space-y-1.5">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#FFD700]">
            For Salon Owners & Barbers
          </p>
          <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            Own a salon? Manage bookings with AI & zero wait chaos.
          </h2>
          <p className="text-xs sm:text-sm text-white/60">
            Automate phone confirmations, fill empty chairs, and track daily earnings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto shrink-0">
          <motion.a
            href={businessUrl}
            onClick={onDownload}
            target={businessUrl.startsWith('http') ? '_blank' : undefined}
            rel={businessUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 450, damping: 24 }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-white text-[#09090B] hover:bg-zinc-100 text-xs sm:text-sm font-extrabold shadow-[0_10px_28px_rgba(255,255,255,0.18)] border border-white transition-colors flex-1 sm:flex-none"
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>QUTTR Business App</span>
          </motion.a>
          <motion.a
            href="tel:+919519953149"
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 450, damping: 24 }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#1A1A22] hover:bg-[#24242F] border border-[#FFD700]/55 hover:border-[#FFD700] text-xs sm:text-sm font-extrabold text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-colors flex-1 sm:flex-none"
          >
            <Phone className="w-4 h-4 text-[#FFD700] shrink-0" />
            <span>Call Support</span>
          </motion.a>
        </div>
      </div>
    </section>
  );
}

function FooterBar() {
  return (
    <footer className="max-w-5xl mx-auto px-4 pt-8 pb-4 text-center sm:text-left">
      <div className="pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/45">
        <p>© 2026 QUTTR · Skip the Wait. Walk in Fresh.</p>
        <div className="flex items-center gap-5">
          <a href="mailto:support@quttrr.com" className="hover:text-white transition-colors">
            support@quttrr.com
          </a>
          <a
            href="https://instagram.com/quttrofficial"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors"
          >
            Instagram
          </a>
        </div>
      </div>
    </footer>
  );
}
