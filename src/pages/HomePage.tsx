import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import api from '../api';
import PriceTrendModal from '../components/PriceTrendModal';
import { getVegTelugu } from '../utils/telugu';
import {
  Search, MapPin, TrendingDown, TrendingUp, Loader2,
  Star, ShoppingCart, Trash2, Plus, Minus, Package, Truck, X,
  CreditCard, Banknote, ClipboardList, CheckCircle2, Clock, PackageCheck, Navigation, Zap, RotateCcw, XCircle
} from 'lucide-react';

const LiveDeliveryMap = lazy(() => import('../components/LiveDeliveryMap'));
import { useCartStore } from '../store/useCartStore';
import { useAuthStore } from '../store/useAuthStore';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { calculateDistance } from '../utils/distance';

interface Recommendation { vegetable: string; district: string; lat: number; lon: number; avg_price: number; predicted_price: number; }
interface SearchResult { id?: string; farmer_name?: string; mobile?: string; land_acres?: number; vegetable: string; district: string; lat?: number; lon?: number; avg_price: number; quantity?: number; farmer_id?: string; farm_count?: number; is_pool?: boolean; }

const VEG_EMOJIS: Record<string, string> = {
  Tomato: '🍅', Onion: '🧅', Carrot: '🥕', Brinjal: '🍆', Capsicum: '🫑',
  Cucumber: '🥒', Cabbage: '🥬', Potato: '🥔', Corn: '🌽', Spinach: '🌿',
  Cauliflower: '🥦', Peas: '🫛', Beans: '🫘', Radish: '🔴', Ginger: '🪤',
};
const VEG_CATEGORIES: Record<string, string[]> = {
  'All': [],
  'Daily Staples': ['tomato', 'onion', 'potato', 'brinjal'],
  'Leafy & Fresh': ['spinach', 'cabbage', 'cauliflower', 'peas', 'beans'],
  'Gourds & Salad': ['bottle gourd', 'cucumber', 'okra', 'radish', 'carrot'],
  'Spices & Peppers': ['green chilli', 'chilli', 'capsicum', 'ginger'],
};

const getEmoji = (name: string) => {
  const key = Object.keys(VEG_EMOJIS).find(k => name.toLowerCase().includes(k.toLowerCase()));
  return key ? VEG_EMOJIS[key] : '🥗';
};

export default function HomePage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchDistrict, setSearchDistrict] = useState(localStorage.getItem('consumer_location') || 'Guntur');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [districts, setDistricts] = useState<{ district: string }[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingRecs, setLoadingRecs] = useState(true);
  
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<any>(null);
  const deliveryMethod = 'delivery';
  const PLATFORM_FEE = 5;
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'cod'>('upi');
  const [deliveryAddressInput, setDeliveryAddressInput] = useState(localStorage.getItem('consumer_delivery_address') || '');
  const [consumerOrders, setConsumerOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<'cart' | 'receipt'>('cart');
  const [isProcessing, setIsProcessing] = useState(false);
  const [receiptData, setReceiptData] = useState<any>(null);
  const [consumerLoc, setConsumerLoc] = useState<{lat: number, lon: number} | null>(null);
  const [locatingConsumer, setLocatingConsumer] = useState(false);

  const [locationMode, setLocationMode] = useState<'gps' | 'manual'>(
    (localStorage.getItem('consumer_loc_mode') as 'gps' | 'manual') || 'gps'
  );
  const [manualStreet, setManualStreet] = useState(localStorage.getItem('consumer_street') || '');
  const [manualCity, setManualCity] = useState(localStorage.getItem('consumer_city') || '');
  const [manualDistrict, setManualDistrict] = useState(localStorage.getItem('consumer_district') || 'Guntur');
  const [manualPincode, setManualPincode] = useState(localStorage.getItem('consumer_pincode') || '');

  const [geocodingStatus, setGeocodingStatus] = useState('');
  const [trendModal, setTrendModal] = useState<{ open: boolean; vegetable: string; district: string }>({
    open: false,
    vegetable: '',
    district: '',
  });
  const [resolvedAddress, setResolvedAddress] = useState('');

  useEffect(() => {
    localStorage.setItem('consumer_loc_mode', locationMode);
    localStorage.setItem('consumer_street', manualStreet);
    localStorage.setItem('consumer_city', manualCity);
    localStorage.setItem('consumer_district', manualDistrict);
    localStorage.setItem('consumer_pincode', manualPincode);
  }, [locationMode, manualStreet, manualCity, manualDistrict, manualPincode]);

  useEffect(() => {
    if (locationMode !== 'manual') {
      setGeocodingStatus('');
      setResolvedAddress('');
      return;
    }

    // If address fields are completely empty, default to district center immediately
    if (!manualStreet && !manualCity && !manualPincode) {
      const dist = districts.find(d => d.district.toLowerCase() === manualDistrict.toLowerCase());
      if (dist && (dist as any).latitude && (dist as any).longitude) {
        setConsumerLoc({ lat: Number((dist as any).latitude), lon: Number((dist as any).longitude) });
      }
      setResolvedAddress('');
      setGeocodingStatus('');
      return;
    }

    setGeocodingStatus('Detecting exact address location...');
    const delayDebounceFn = setTimeout(async () => {
      const queryParts = [];
      if (manualStreet) queryParts.push(manualStreet);
      if (manualCity) queryParts.push(manualCity);
      if (manualDistrict) queryParts.push(manualDistrict);
      if (manualPincode) queryParts.push(manualPincode);
      queryParts.push("Andhra Pradesh", "India");
      const query = encodeURIComponent(queryParts.join(", "));

      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${query}&limit=1`);
        const data = await res.json();
        if (data && data.length > 0) {
          const lat = parseFloat(data[0].lat);
          const lon = parseFloat(data[0].lon);
          setConsumerLoc({ lat, lon });
          // Shorten display name for cleaner UI presentation
          const shortAddress = data[0].display_name.split(',').slice(0, 3).join(',');
          setResolvedAddress(shortAddress);
          setGeocodingStatus('');
        } else {
          // Fallback to district center
          const dist = districts.find(d => d.district.toLowerCase() === manualDistrict.toLowerCase());
          if (dist && (dist as any).latitude && (dist as any).longitude) {
            setConsumerLoc({ lat: Number((dist as any).latitude), lon: Number((dist as any).longitude) });
          }
          setResolvedAddress('');
          setGeocodingStatus('Exact address not found, using district center');
        }
      } catch (err) {
        console.error("Geocoding error:", err);
        // Fallback to district center
        const dist = districts.find(d => d.district.toLowerCase() === manualDistrict.toLowerCase());
        if (dist && (dist as any).latitude && (dist as any).longitude) {
          setConsumerLoc({ lat: Number((dist as any).latitude), lon: Number((dist as any).longitude) });
        }
        setResolvedAddress('');
        setGeocodingStatus('Geocoding error, using district center');
      }
    }, 1200);

    return () => clearTimeout(delayDebounceFn);
  }, [locationMode, manualStreet, manualCity, manualDistrict, manualPincode, districts]);

  const safeSearchResults = Array.isArray(searchResults) ? searchResults : [];
  const displayedResults = selectedCategory === 'All'
    ? safeSearchResults
    : safeSearchResults.filter((res) => {
        const keywords = VEG_CATEGORIES[selectedCategory] || [];
        const vegName = String(res?.vegetable || '').toLowerCase();
        return keywords.some((kw) => vegName.includes(kw));
      });
  const safeDistricts = Array.isArray(districts) ? districts : [];
  const safeRecommendations = Array.isArray(recommendations) ? recommendations : [];
  
  const { items, addItem, removeItem, updateQuantity, getTotal, clearCart } = useCartStore();
  const { userId: currentUserId, name: currentUserName, mobile: currentUserMobile } = useAuthStore();
  const latestSearchRef = useRef({ query: '', district: '' });
  const latestRequestIdRef = useRef(0);
  const isFirstSearchRef = useRef(true);

  const userLocation = locationMode === 'manual' ? manualDistrict : (localStorage.getItem('consumer_location') || 'Guntur');
  const defaultAddress = resolvedAddress || [manualStreet, manualCity, userLocation, manualPincode].filter(Boolean).join(', ');
  const finalDeliveryAddress = deliveryAddressInput.trim() || defaultAddress || userLocation;

  const calculateTotalDeliveryFee = () => {
    const subtotal = getTotal();
    if (subtotal >= 199) return 0; // FREE Delivery on orders >= ₹199
    return 20; // Flat ₹20 delivery fee
  };

  const fetchConsumerOrders = async () => {
    if (!currentUserId) return;
    setLoadingOrders(true);
    try {
      const res = await api.get(`/farmer/consumer-orders?user_id=${encodeURIComponent(currentUserId)}`);
      if (res.data.success) {
        const fetchedOrders = res.data.orders || [];
        setConsumerOrders(fetchedOrders);
        setTrackedOrder((prev: any) => {
          if (!prev) return null;
          const updated = fetchedOrders.find((o: any) => o.id === prev.id);
          return updated || prev;
        });
      }
    } catch (err) {
      console.error("Failed to fetch orders:", err);
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleCompleteOrder = async (orderId: string) => {
    setTrackedOrder((prev: any) => (prev && prev.id === orderId ? { ...prev, status: 'delivered' } : prev));
    setConsumerOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'delivered' } : o)));
    try {
      const res = await api.put(`/farmer/consumer-orders/${encodeURIComponent(orderId)}/complete`, {
        user_id: currentUserId || 'guest',
      });
      if (res.data.success && res.data.order) {
        setTrackedOrder((prev: any) => (prev && prev.id === orderId ? res.data.order : prev));
        setConsumerOrders((prev) => prev.map((o) => (o.id === orderId ? res.data.order : o)));
        toast.success(`Order ${orderId} delivered!`);
      }
    } catch (err) {
      console.error('Failed to mark order delivered:', err);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setCancellingOrderId(orderId);
    try {
      const res = await api.put(`/farmer/consumer-orders/${encodeURIComponent(orderId)}/cancel`, {
        user_id: currentUserId || 'guest',
      });
      if (res.data.success && res.data.order) {
        setConsumerOrders((prev) => prev.map((o) => (o.id === orderId ? res.data.order : o)));
        setTrackedOrder((prev: any) => (prev && prev.id === orderId ? null : prev));
        toast.success(`Order ${orderId} cancelled & stock restored.`);
        try { await fetchVegetables(searchQuery, searchDistrict); } catch {}
      } else {
        toast.error(res.data.message || 'Could not cancel order');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Could not cancel order');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleReorder = async (ord: any) => {
    const rawItems = Array.isArray(ord?.items) ? ord.items : [];
    if (rawItems.length === 0) {
      toast.error('No items found in this order');
      return;
    }

    // Aggregate multi-farmer split items by vegetable name
    const grouped: Record<string, { vegetable: string; district: string; qty: number }> = {};
    for (const it of rawItems) {
      const veg = String(it.vegetable || '').trim();
      if (!veg) continue;
      const key = veg.toLowerCase();
      if (!grouped[key]) {
        grouped[key] = { vegetable: veg, district: it.district || ord.consumer_district || userLocation, qty: 0 };
      }
      grouped[key].qty += Number(it.quantity || 1);
    }

    let liveList: SearchResult[] = safeSearchResults;
    try {
      const params = new URLSearchParams();
      if (consumerLoc?.lat && consumerLoc?.lon) {
        params.set('lat', String(consumerLoc.lat));
        params.set('lon', String(consumerLoc.lon));
      } else {
        const targetDist = ord.consumer_district || userLocation;
        if (targetDist) params.set('district', targetDist);
      }
      const res = await api.get(`/vegetables?${params.toString()}`);
      if (res.data.success && Array.isArray(res.data.results)) {
        liveList = res.data.results;
      }
    } catch {}

    let addedCount = 0;
    const skipped: string[] = [];
    for (const reqItem of Object.values(grouped)) {
      const match = liveList.find(
        (r) => String(r.vegetable || '').toLowerCase() === reqItem.vegetable.toLowerCase()
      );
      if (!match || !match.id || !match.farmer_id || (typeof match.quantity === 'number' && match.quantity <= 0)) {
        skipped.push(reqItem.vegetable);
        continue;
      }
      const maxStock = typeof match.quantity === 'number' ? match.quantity : reqItem.qty;
      const qtyToAdd = Math.min(reqItem.qty, maxStock);
      addItem({
        id: match.id,
        vegetable: match.vegetable,
        district: match.district || reqItem.district,
        quantity: qtyToAdd,
        price: match.avg_price,
        farmer_name: match.farmer_name || 'AgriSmart Hub',
        farmer_id: match.farmer_id,
        mobile: 'Protected',
        lat: match.lat,
        lon: match.lon,
      });
      addedCount += 1;
    }

    if (addedCount > 0) {
      setIsOrdersOpen(false);
      setCheckoutStep('cart');
      setIsCartOpen(true);
      if (skipped.length > 0) {
        toast.success(`Reordered ${addedCount} item(s). Out of stock: ${skipped.join(', ')}`);
      } else {
        toast.success(`Added items from ${ord.id} to cart!`);
      }
    } else {
      toast.error(`Sorry, ${skipped.join(', ') || 'these items'} are currently out of stock nearby.`);
    }
  };

  const buildCheckoutPayload = () => ({
    user_id: currentUserId || 'guest',
    consumer_name: currentUserName || 'Customer',
    consumer_mobile: currentUserMobile || '',
    delivery_address: finalDeliveryAddress,
    items: items.map(i => ({
      product_id: String(i.id),
      farmer_id: String(i.farmer_id),
      quantity: Number(i.quantity),
      price_per_kg: Number(i.price),
      vegetable: i.vegetable,
      district: i.district,
    })),
    delivery_type: 'home_delivery',
    payment_method: paymentMethod,
    delivery_fee: calculateTotalDeliveryFee(),
    platform_fee: PLATFORM_FEE,
    consumer_lat: consumerLoc?.lat || null,
    consumer_lon: consumerLoc?.lon || null,
    consumer_district: userLocation,
  });

  const handleProceedCheckout = async () => {
    setIsProcessing(true);
    try {
      if (items.length === 0) { toast.error("Cart is empty"); setIsProcessing(false); return; }
      if (!finalDeliveryAddress.trim()) { toast.error("Please enter a delivery address"); setIsProcessing(false); return; }
      localStorage.setItem('consumer_delivery_address', finalDeliveryAddress);
      const res = await api.post('/farmer/checkout/validate', buildCheckoutPayload());
      if (res.data.success) {
        const deliveryFee = calculateTotalDeliveryFee();
        setReceiptData({
          id: 'ORD-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
          date: new Date().toLocaleString(),
          delivery: deliveryMethod,
          paymentMethod: paymentMethod === 'upi' ? 'UPI (Instant)' : 'Cash on Delivery',
          address: finalDeliveryAddress,
          subtotal: getTotal(),
          deliveryFee,
          platformFee: PLATFORM_FEE,
          total: getTotal() + deliveryFee + PLATFORM_FEE,
          items: [...items]
        });
        setCheckoutStep('receipt');
      } else { toast.error(res.data.message || "Insufficient stock."); }
    } catch (e: any) { toast.error(e.response?.data?.message || "Server error, try again"); }
    setIsProcessing(false);
  };

  const handleConfirmOrder = async () => {
    setIsProcessing(true);
    try {
      const res = await api.post('/farmer/checkout/confirm', buildCheckoutPayload());
      if (res.data.success) {
        if (res.data.order?.id) {
          setReceiptData((prev: any) => prev ? { ...prev, id: res.data.order.id } : prev);
          await new Promise((r) => setTimeout(r, 100));
        }
        const receiptEl = document.getElementById("receipt-area");
        if (receiptEl) {
          try {
            const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
              import('html2canvas'),
              import('jspdf'),
            ]);
            const canvas = await html2canvas(receiptEl, { scale: 2 });
            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF();
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
            pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`AgriSmart_Receipt_${res.data.order?.id || Date.now()}.pdf`);
          } catch (pdfErr) {
            console.error("PDF generation error:", pdfErr);
          }
        }
        toast.success(`Order ${res.data.order?.id || ''} Confirmed! Receipt Downloaded.`);
        clearCart();
        setCheckoutStep('cart');
        setIsCartOpen(false);
        await Promise.all([
          fetchVegetables(searchQuery, searchDistrict),
          fetchConsumerOrders(),
        ]);
        if (res.data.order) {
          setTrackedOrder(res.data.order);
        } else {
          setIsOrdersOpen(true);
        }
      } else { toast.error(res.data.message || "Order failed."); setCheckoutStep('cart'); }
    } catch (e: any) { toast.error("Server error occurred."); }
    setIsProcessing(false);
  };

  const fetchVegetables = async (query: string, district: string) => {
    const requestId = ++latestRequestIdRef.current;
    const params = new URLSearchParams();
    if (query.trim()) params.set('name', query.trim());
    if (district.trim()) params.set('district', district.trim());
    if (consumerLoc?.lat && consumerLoc?.lon) {
      params.set('lat', String(consumerLoc.lat));
      params.set('lon', String(consumerLoc.lon));
    }
    const res = await api.get(params.toString() ? `/vegetables?${params.toString()}` : '/vegetables');
    if (requestId === latestRequestIdRef.current && res.data.success) {
      const next = res.data.results || [];
      setSearchResults((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }
  };

  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const [recRes, distRes] = await Promise.all([
          api.get(`/recommendations?district=${userLocation}`),
          api.get('/districts'),
        ]);
        if (recRes.data.success) setRecommendations(recRes.data.recommendations);
        if (distRes.data.success) setDistricts(distRes.data.districts);
      } catch (err) { console.error(err); }
      finally { setLoadingRecs(false); }
    };
    fetchInitialData();
    fetchConsumerOrders();
  }, []);

  useEffect(() => {
    if (!isOrdersOpen && !trackedOrder) return;
    fetchConsumerOrders();
    const orderPoll = setInterval(() => {
      if (!document.hidden) fetchConsumerOrders();
    }, trackedOrder ? 4000 : 10000);
    return () => clearInterval(orderPoll);
  }, [isOrdersOpen, Boolean(trackedOrder)]);

  useEffect(() => {
    latestSearchRef.current = { query: searchQuery, district: searchDistrict };
    const delayMs = isFirstSearchRef.current ? 0 : 250;
    isFirstSearchRef.current = false;

    const delayDebounceFn = setTimeout(async () => {
      setLoadingSearch(true);
      try { await fetchVegetables(searchQuery, searchDistrict); } catch {}
      finally { setLoadingSearch(false); }
    }, delayMs);

    const pollInterval = setInterval(async () => {
      if (document.hidden) return;
      try { const { query, district } = latestSearchRef.current; await fetchVegetables(query, district); } catch {}
    }, 30000);

    return () => { clearTimeout(delayDebounceFn); clearInterval(pollInterval); };
  }, [searchQuery, searchDistrict, consumerLoc]);

  const selectStyle = { background: 'rgba(10,15,30,0.8)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: '12px', padding: '12px 16px', width: '100%', outline: 'none', appearance: 'none' as const };

  return (
    <>
      <button 
        onClick={() => setIsCartOpen(true)}
        className="fixed bottom-28 right-8 w-14 h-14 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-2xl hover:scale-110 transition-all z-[80] animate-glow-blue"
      >
        <ShoppingCart className="w-6 h-6" />
        {items.length > 0 && <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#0a0f1e]">{items.reduce((acc, curr) => acc + curr.quantity, 0)}</span>}
      </button>

      <AnimatePresence>
        {isCartOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsCartOpen(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99990]" />
            <motion.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 25 }} className="fixed right-0 top-0 h-full w-full max-w-md glass flex flex-col shadow-2xl z-[99999]" style={{ background: 'rgba(10,15,30,0.98)' }}>
              <div className="p-6 border-b border-white/5 flex items-center justify-between bg-blue-500/10">
                <div className="flex items-center gap-3"><ShoppingCart className="w-6 h-6 text-blue-400" /><h2 className="text-xl font-black text-white">{checkoutStep === 'receipt' ? 'Order Receipt' : 'Your Basket'}</h2></div>
                <button onClick={() => { setIsCartOpen(false); setCheckoutStep('cart'); }}><X className="w-6 h-6 text-slate-400" /></button>
              </div>

              {checkoutStep === 'cart' ? (
                <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col">
                  <div className="p-6 flex flex-col gap-4 flex-1">
                    {items.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center opacity-50 py-16"><Package className="w-16 h-16 mb-4" /><p className="font-bold">Your cart is empty</p></div>
                    ) : (
                      items.map((it) => (
                        <div key={`${it.id}-${it.vegetable}`} className="p-4 rounded-2xl bg-white/5 border border-white/5 flex gap-4">
                          <div className="text-3xl">{getEmoji(it.vegetable)}</div>
                          <div className="flex-1">
                            <div className="flex justify-between"><h4 className="font-bold text-white">{it.vegetable}</h4><button onClick={() => removeItem(it.id, it.vegetable, it.farmer_id)} className="text-red-400"><Trash2 className="w-4 h-4" /></button></div>
                            <p className="text-[10px] text-slate-400 uppercase tracking-widest">{it.farmer_name}</p>
                            <div className="flex justify-between items-center mt-3">
                              <div className="flex items-center gap-3 bg-black/40 rounded-lg p-1 border border-white/5"><button onClick={()=>{ if (it.quantity <= 1) removeItem(it.id, it.vegetable, it.farmer_id); else updateQuantity(it.id, it.vegetable, it.quantity-1, it.farmer_id); }}><Minus className="w-3" /></button><span className="text-xs font-bold">{it.quantity}</span><button onClick={()=>{ const stockItem = safeSearchResults.find(r => String(r.id) === String(it.id) && String(r.farmer_id) === String(it.farmer_id)); if (stockItem && typeof stockItem.quantity === 'number' && it.quantity >= stockItem.quantity) { toast.error(`Only ${stockItem.quantity} kg available`); return; } updateQuantity(it.id, it.vegetable, it.quantity+1, it.farmer_id); }}><Plus className="w-3" /></button></div>
                              <div className="font-black text-white">₹{it.price * it.quantity}</div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  {items.length > 0 && (
                    <div className="p-6 border-t border-white/5 bg-white/5 space-y-4">
                      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300">
                        <Truck className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Direct doorstep delivery from local farmers to your location.</span>
                      </div>

                      {/* Delivery Address */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-blue-400" /> Delivery Address
                        </label>
                        <input
                          type="text"
                          value={deliveryAddressInput}
                          onChange={(e) => setDeliveryAddressInput(e.target.value)}
                          placeholder={defaultAddress || `House No, Street, ${userLocation}`}
                          className="input-dark text-xs py-2"
                        />
                        {!deliveryAddressInput.trim() && (
                          <p className="text-[10px] text-slate-400 truncate">Using: {finalDeliveryAddress}</p>
                        )}
                      </div>

                      {/* Payment Method Selector */}
                      <div className="space-y-2">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Payment Method</label>
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('upi')}
                            className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                              paymentMethod === 'upi'
                                ? 'border-blue-500 bg-blue-500/15 text-white shadow-md shadow-blue-500/10'
                                : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
                            }`}
                          >
                            <CreditCard className={`w-4 h-4 shrink-0 ${paymentMethod === 'upi' ? 'text-blue-400' : ''}`} />
                            <div>
                              <div className="text-xs font-bold leading-tight">UPI Pay</div>
                              <div className="text-[9px] text-slate-400">GPay / PhonePe</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('cod')}
                            className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                              paymentMethod === 'cod'
                                ? 'border-green-500 bg-green-500/15 text-white shadow-md shadow-green-500/10'
                                : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
                            }`}
                          >
                            <Banknote className={`w-4 h-4 shrink-0 ${paymentMethod === 'cod' ? 'text-green-400' : ''}`} />
                            <div>
                              <div className="text-xs font-bold leading-tight">Cash on Delivery</div>
                              <div className="text-[9px] text-slate-400">Pay at doorstep</div>
                            </div>
                          </button>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs">
                        {getTotal() >= 199 ? (
                          <p className="text-green-400 font-bold flex items-center gap-1.5">
                            🎉 <span>FREE Delivery Unlocked! (Order &gt;= ₹199)</span>
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="flex justify-between text-[11px] text-slate-300">
                              <span>Add <b>₹{199 - getTotal()}</b> more for <b>FREE Delivery</b></span>
                              <span className="text-blue-400 font-bold">₹{getTotal()}/199</span>
                            </div>
                            <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                              <div 
                                className="bg-blue-500 h-full rounded-full transition-all duration-300" 
                                style={{ width: `${Math.min(100, (getTotal() / 199) * 100)}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-between text-sm"><span>Produce Subtotal</span><span>₹{getTotal()}</span></div>
                      <div className="flex justify-between text-sm">
                        <span>Home Delivery</span>
                        <span className="text-green-400 font-bold">
                          {calculateTotalDeliveryFee() === 0 
                            ? 'FREE (Order >= ₹199)' 
                            : '₹20 Flat Rate'}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-300 flex items-center gap-1">
                          Platform & Tech Fee
                          <span className="text-[10px] text-slate-500">(Supports AgriSmart)</span>
                        </span>
                        <span className="text-white font-medium">₹{PLATFORM_FEE}</span>
                      </div>
                      <div className="flex justify-between border-t border-white/10 pt-4 mb-2"><span className="text-lg font-black text-white">Total</span><span className="text-2xl font-black text-green-400">₹{getTotal() + calculateTotalDeliveryFee() + PLATFORM_FEE}</span></div>
                      {items.some(i => consumerLoc && i.lat && i.lon && (calculateDistance(consumerLoc.lat, consumerLoc.lon, i.lat, i.lon) || 0) > 10.0) && (
                        <p className="text-[10px] text-red-400 font-bold text-center mt-2">
                          ⚠️ Some items in your basket are too far (&gt;10km) for home delivery. Please remove them.
                        </p>
                      )}
                      <button 
                        onClick={handleProceedCheckout} 
                        disabled={
                          isProcessing || 
                          items.some(i => consumerLoc && i.lat && i.lon && (calculateDistance(consumerLoc.lat, consumerLoc.lon, i.lat, i.lon) || 0) > 10.0)
                        } 
                        className="w-full py-4 rounded-2xl bg-blue-600 text-white font-black hover:bg-blue-500 disabled:opacity-50"
                      >
                        {isProcessing ? 'Checking stock...' : 'Checkout Now'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col p-6 overflow-y-auto custom-scrollbar">
                  <div id="receipt-area" className="bg-white text-black p-6 rounded-xl shadow-lg mb-6">
                    <h3 className="text-xl font-black text-center mb-4">AgriSmart Receipt</h3>
                    <p className="text-[10px] text-slate-500 flex justify-between"><span>ID: {receiptData?.id}</span> <span>{receiptData?.date}</span></p>
                    <p className="text-[10px] text-slate-600 mt-2"><b>Deliver To:</b> {receiptData?.address}</p>
                    <p className="text-[10px] text-slate-600 mt-1"><b>Payment:</b> {receiptData?.paymentMethod}</p>
                    <div className="mt-4 border-y py-4 space-y-2">
                       {receiptData?.items.map((it:any) => (<div key={it.id} className="flex justify-between text-xs"><span>{it.quantity}kg x {it.vegetable}</span><span>₹{it.price * it.quantity}</span></div>))}
                    </div>
                    <div className="mt-3 space-y-1 text-xs text-slate-600">
                      <div className="flex justify-between"><span>Subtotal</span><span>₹{receiptData?.subtotal}</span></div>
                      <div className="flex justify-between"><span>Home Delivery</span><span>{receiptData?.deliveryFee === 0 ? 'FREE' : `₹${receiptData?.deliveryFee}`}</span></div>
                      <div className="flex justify-between"><span>Platform & Service Fee</span><span>₹{receiptData?.platformFee ?? 5}</span></div>
                    </div>
                    <div className="mt-3 pt-2 border-t flex justify-between font-black text-lg"><span>TOTAL</span><span>₹{receiptData?.total}</span></div>
                    <p className="mt-4 text-[10px] text-slate-500">🚚 Direct doorstep delivery from local farmers. Packaged and dispatched to your registered address.</p>
                  </div>
                  <div className="space-y-2.5">
                    <button onClick={handleConfirmOrder} disabled={isProcessing} className="w-full py-4 rounded-2xl bg-green-500 text-white font-black hover:bg-green-400 disabled:opacity-50 flex items-center justify-center gap-2">{isProcessing ? <Loader2 className="animate-spin" /> : 'Confirm Order & Download'}</button>
                    <button onClick={() => setCheckoutStep('cart')} disabled={isProcessing} className="w-full py-2.5 rounded-xl bg-white/5 text-slate-300 text-xs font-bold hover:bg-white/10">← Back to Cart</button>
                  </div>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8 pb-24">
        {/* Top Storefront Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Fresh Farm Market</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Delivering to <b className="text-green-400">{userLocation}</b> · Direct from verified AP farms
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsOrdersOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-2 transition-all shadow-lg"
            >
              <ClipboardList className="w-4 h-4 text-blue-400" />
              <span>My Orders</span>
              {consumerOrders.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px]">
                  {consumerOrders.length}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="grid lg:grid-cols-4 gap-6">
          <div className="lg:col-span-1 space-y-4">
            <div className="p-5 rounded-2xl glass border-green-500/20 shadow-xl">
              <h2 className="text-lg font-black text-white mb-4 flex items-center gap-2"><Search className="w-5 h-5 text-green-400" />Find Produce</h2>
              <div className="space-y-3">
                <input type="text" placeholder="Search..." value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} className="input-dark" />
                <select value={searchDistrict} onChange={e=>setSearchDistrict(e.target.value)} style={selectStyle} className="text-sm"><option value="">All Districts</option>{safeDistricts.map(d=><option key={d.district} value={d.district}>{d.district}</option>)}</select>
                
                <div className="border-t border-white/5 pt-3 mt-3">
                  <label className="text-[11px] font-black text-green-300 block mb-2 flex items-center gap-1">
                    📍 Location Mode
                  </label>
                  <div className="flex p-1 rounded-xl mb-3 bg-slate-900/60 border border-white/5">
                    <button 
                      type="button" 
                      onClick={() => setLocationMode('gps')} 
                      className={`flex-1 py-1.5 text-[10px] font-bold rounded-lg transition-all ${locationMode === 'gps' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400'}`}
                    >
                      Auto GPS
                    </button>
                    <button 
                      type="button" 
                      onClick={() => setLocationMode('manual')} 
                      className={`flex-1 py-1.5 text-[10px] font-bold rounded-lg transition-all ${locationMode === 'manual' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400'}`}
                    >
                      Manual Address
                    </button>
                  </div>

                  {locationMode === 'gps' ? (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => { if(!navigator.geolocation) return; setLocatingConsumer(true); navigator.geolocation.getCurrentPosition(async (p)=>{setConsumerLoc({lat:p.coords.latitude,lon:p.coords.longitude});setLocatingConsumer(false);toast.success('Location locked!');try { const revRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${p.coords.latitude}&lon=${p.coords.longitude}`); const revData = await revRes.json(); const newDist = revData.address?.state_district || revData.address?.city || 'Guntur'; localStorage.setItem('consumer_location', newDist); } catch {} },()=>{setLocatingConsumer(false);toast.error('Failed to get location');}); }} className="flex-1 py-2 rounded-xl text-[10px] font-bold uppercase transition-all bg-blue-500/10 border border-blue-500/30 text-blue-300 hover:bg-blue-500/20 flex items-center justify-center gap-1">
                        {locatingConsumer ? <Loader2 className="animate-spin w-3" /> : <MapPin className="w-3" />} {consumerLoc ? '📍 GPS Locked' : '🎯 GPS Detect'}
                      </button>
                      {searchDistrict && (
                        <button 
                          type="button"
                          onClick={() => {
                            const dist = safeDistricts.find(d => d.district === searchDistrict);
                            if (dist && (dist as any).latitude && (dist as any).longitude) {
                              setConsumerLoc({ lat: Number((dist as any).latitude), lon: Number((dist as any).longitude) });
                              toast.success(`Delivery location set to ${searchDistrict}`);
                            }
                          }} 
                          className="flex-1 py-2 rounded-xl text-[10px] font-bold uppercase transition-all bg-green-500/10 border border-green-500/30 text-green-300 hover:bg-green-500/20 flex items-center justify-center gap-1"
                        >
                          📍 District Center
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5 animate-scale-in">
                      <input 
                        type="text" 
                        placeholder="Street / House No." 
                        value={manualStreet} 
                        onChange={e => setManualStreet(e.target.value)} 
                        className="input-dark text-xs py-2 px-3" 
                      />
                      <input 
                        type="text" 
                        placeholder="City / Town" 
                        value={manualCity} 
                        onChange={e => setManualCity(e.target.value)} 
                        className="input-dark text-xs py-2 px-3" 
                      />
                      <select 
                        value={manualDistrict} 
                        onChange={e => setManualDistrict(e.target.value)} 
                        style={{ ...selectStyle, padding: '8px 12px' }} 
                        className="text-xs"
                      >
                        {safeDistricts.map(d=><option key={d.district} value={d.district}>{d.district}</option>)}
                      </select>
                      <input 
                        type="text" 
                        placeholder="Pincode" 
                        value={manualPincode} 
                        onChange={e => setManualPincode(e.target.value)} 
                        className="input-dark text-xs py-2 px-3" 
                      />
                      <div className="text-[10px] text-blue-300 font-medium px-1 mt-1 flex flex-col gap-0.5">
                        {geocodingStatus ? (
                          <div className="flex items-center gap-1 text-yellow-300/80">
                            <Loader2 className="animate-spin w-2.5 h-2.5" />
                            <span>{geocodingStatus}</span>
                          </div>
                        ) : resolvedAddress ? (
                          <div className="text-green-300/90 leading-tight">
                            <span>📍 Address locked: </span>
                            <span className="font-semibold text-white">{resolvedAddress}</span>
                          </div>
                        ) : (
                          <div className="text-blue-300/80">
                            <span>📍 Distance calculated from {manualDistrict} center</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {/* Quick Delivery Promise Note */}
              <div className="mt-4 p-3 rounded-xl bg-green-500/10 border border-green-500/20 text-[11px] text-green-300 flex items-center gap-2">
                <Zap className="w-4 h-4 text-yellow-400 shrink-0" />
                <span>Orders include live 🛵 rider tracking on map after checkout.</span>
              </div>
            </div>
          </div>

          {/* Blinkit-Style 3-Column Fresh Produce Store Grid */}
          <div className="lg:col-span-3 rounded-2xl glass border-green-500/20 shadow-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-4 border-b border-white/5">
              <div>
                <h2 className="text-xl font-black text-white flex items-center gap-2">
                  <span>🛒 Fresh Farm Produce</span>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-green-500/15 text-green-400 border border-green-500/25 font-bold">
                    {displayedResults.length} available
                  </span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Freshly harvested in {searchDistrict || 'Andhra Pradesh'} · Direct doorstep delivery
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs font-bold text-blue-300 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-blue-400" />
                <span>Est. Delivery: 25–35 mins</span>
              </div>
            </div>

            {/* Category Quick-Filter Pills */}
            <div className="flex flex-wrap gap-2 mb-5">
              {Object.keys(VEG_CATEGORIES).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all border ${
                    selectedCategory === cat
                      ? 'bg-green-600 text-white border-green-500 shadow-md shadow-green-600/20'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:border-green-500/30'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {loadingSearch && displayedResults.length === 0 ? (
              <div className="py-24 flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-green-400" />
                <p className="text-xs text-slate-400">Loading fresh harvests...</p>
              </div>
            ) : displayedResults.length === 0 ? (
              <div className="py-20 text-center space-y-2 opacity-70">
                <Package className="w-12 h-12 mx-auto text-slate-500" />
                <p className="font-bold text-white">No produce found for this filter</p>
                <p className="text-xs text-slate-400">Try selecting "All" categories or clearing your search box.</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4 max-h-[620px] overflow-y-auto pr-1 custom-scrollbar">
                {displayedResults.slice(0, 30).map((res, i) => {
                  if (!res) return null;
                  const distance = (consumerLoc && typeof res.lat === 'number' && !isNaN(res.lat) && typeof res.lon === 'number' && !isNaN(res.lon))
                    ? calculateDistance(consumerLoc.lat, consumerLoc.lon, res.lat, res.lon)
                    : null;
                  const etaMins = distance !== null ? Math.max(15, Math.min(45, Math.round(15 + distance * 2.5))) : 30;
                  const inCartItem = items.find(
                    (it) => String(it.id) === String(res.id) && String(it.farmer_id) === String(res.farmer_id)
                  );
                  const outOfStock = typeof res.quantity === 'number' && res.quantity <= 0;

                  return (
                    <div key={res.id || i} className="p-4 rounded-2xl bg-white/5 border border-white/10 hover:border-green-500/35 transition-all flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex justify-between items-start gap-2 mb-3">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center text-2xl shrink-0">
                              {getEmoji(res.vegetable)}
                            </div>
                            <div>
                              <h4 className="font-black text-white text-sm leading-tight">
                                {res.vegetable}
                              </h4>
                              {getVegTelugu(res.vegetable) && (
                                <span className="text-xs text-green-400 font-semibold block">
                                  {getVegTelugu(res.vegetable)}
                                </span>
                              )}
                              <p className="text-[10px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">
                                <span>📍 {res.district}</span>
                                <span>·</span>
                                <span className="text-blue-300 font-semibold">⚡ {etaMins} mins</span>
                                {res.farm_count && res.farm_count > 0 && (
                                  <>
                                    <span>·</span>
                                    <span className="text-emerald-300 font-semibold">🌾 {res.farm_count} Local {res.farm_count === 1 ? 'Farm' : 'Farms'}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setTrendModal({ open: true, vegetable: res.vegetable, district: res.district })}
                            className="p-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/20 transition-all shrink-0"
                            title="View 30-Day AI Price Forecast"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-xs py-2 px-3 rounded-xl bg-slate-900/60 border border-white/5">
                          <span className="text-[11px] text-slate-400">
                            {typeof res.quantity === 'number'
                              ? (res.is_pool ? `Total Stock: ${res.quantity} kg` : `${res.quantity} kg in stock`)
                              : 'Verified Hub'}
                          </span>
                          <span className="text-base font-black text-white">
                            ₹{res.avg_price}<span className="text-[10px] font-normal text-slate-400 ml-0.5">/kg</span>
                          </span>
                        </div>
                      </div>

                      {inCartItem ? (
                        <div className="flex items-center justify-between bg-green-600 rounded-xl p-1 text-white font-black shadow-md shadow-green-600/20">
                          <button
                            type="button"
                            onClick={() => {
                              if (inCartItem.quantity <= 1) {
                                removeItem(inCartItem.id, inCartItem.vegetable, inCartItem.farmer_id);
                              } else {
                                updateQuantity(inCartItem.id, inCartItem.vegetable, inCartItem.quantity - 1, inCartItem.farmer_id);
                              }
                            }}
                            className="px-3 py-1.5 hover:bg-green-700 rounded-lg transition-colors"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs">{inCartItem.quantity} kg in cart</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (typeof res.quantity === 'number' && inCartItem.quantity >= res.quantity) {
                                toast.error(`Max available stock (${res.quantity} kg) reached`);
                                return;
                              }
                              updateQuantity(inCartItem.id, inCartItem.vegetable, inCartItem.quantity + 1, inCartItem.farmer_id);
                            }}
                            className="px-3 py-1.5 hover:bg-green-700 rounded-lg transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => {
                            if (!res.id || !res.farmer_id) { toast.error("Invalid listing data"); return; }
                            if (outOfStock) { toast.error("Out of stock"); return; }
                            addItem({
                              id: res.id,
                              vegetable: res.vegetable,
                              district: res.district,
                              quantity: 1,
                              price: res.avg_price,
                              farmer_name: res.farmer_name || 'Verified Farmer',
                              farmer_id: res.farmer_id,
                              mobile: 'Protected',
                              lat: res.lat,
                              lon: res.lon
                            });
                            toast.success(`Added ${res.vegetable} to cart!`);
                          }}
                          className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 transition-all text-xs font-black uppercase flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/20"
                        >
                          <Plus className="w-3.5 h-3.5" /> {outOfStock ? 'Out of Stock' : 'Add to Cart'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="flex items-center gap-3 mb-6"><div className="p-2 bg-blue-500/20 rounded-xl"><TrendingDown className="w-5 h-5 text-blue-400" /></div><div><h2 className="text-2xl font-black text-white">Recommended Near You</h2><p className="text-sm text-slate-500 uppercase tracking-widest leading-none mt-1">AI picks for {userLocation}</p></div></div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {safeRecommendations.map((rec, i) => {
              if (!rec) return null;
              return (
                <div key={i} className="p-5 rounded-2xl glass border-white/5 hover:border-green-500/30 transition-all card-lift">
                  <div className="flex justify-between items-start mb-4"><div className="w-12 h-12 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center justify-center text-2xl">{getEmoji(rec.vegetable)}</div><span className="text-[10px] font-bold px-2 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center gap-1 uppercase"><Star className="w-2.5 h-2.5" /> AI Pick</span></div>
                  <h3 className="font-black text-white mb-1 flex items-baseline gap-1.5">
                    <span>{rec.vegetable}</span>
                    {getVegTelugu(rec.vegetable) && <span className="text-xs text-green-400/90 font-medium">({getVegTelugu(rec.vegetable)})</span>}
                  </h3><p className="text-[10px] text-slate-500 flex items-center gap-1 mb-4"><MapPin className="w-2.5" /> {rec.district}</p>
                  <div className="pt-3 border-t border-white/5 flex items-end justify-between">
                    <div>
                      <p className="text-[9px] font-bold uppercase text-slate-500 mb-1">Latest Market</p>
                      <p className="text-xl font-black text-white">₹{rec.avg_price}<span className="text-[10px] font-normal text-slate-500 ml-0.5">/kg</span></p>
                    </div>
                    <div className="text-right">
                      <p className="text-[9px] font-bold uppercase text-blue-400 mb-1">AI Forecast</p>
                      <p className="text-lg font-black text-green-400">₹{rec.predicted_price}<span className="text-[10px] font-normal text-slate-500 ml-0.5">/kg</span></p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrendModal({ open: true, vegetable: rec.vegetable, district: rec.district })}
                    className="w-full mt-3 py-1.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/20 text-[10px] font-bold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <TrendingUp className="w-3 h-3" /> 30-Day AI Trend
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isOrdersOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsOrdersOpen(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99990]" />
            <motion.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 25 }} className="fixed right-0 top-0 h-full w-full max-w-md glass flex flex-col shadow-2xl z-[99999]" style={{ background: 'rgba(10,15,30,0.98)' }}>
              <div className="p-6 border-b border-white/5 flex items-center justify-between bg-green-500/10">
                <div className="flex items-center gap-3">
                  <ClipboardList className="w-6 h-6 text-green-400" />
                  <div>
                    <h2 className="text-xl font-black text-white">My Orders</h2>
                    <p className="text-[10px] text-slate-400 uppercase tracking-widest">Live delivery tracking</p>
                  </div>
                </div>
                <button onClick={() => setIsOrdersOpen(false)}><X className="w-6 h-6 text-slate-400" /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
                {loadingOrders && consumerOrders.length === 0 ? (
                  <div className="py-20 flex flex-col items-center justify-center gap-3">
                    <Loader2 className="w-8 h-8 animate-spin text-green-400" />
                    <p className="text-xs text-slate-400">Loading your orders...</p>
                  </div>
                ) : consumerOrders.length === 0 ? (
                  <div className="py-20 flex flex-col items-center justify-center text-center opacity-60">
                    <Package className="w-14 h-14 mb-3 text-slate-500" />
                    <p className="font-bold text-white">No orders yet</p>
                    <p className="text-xs text-slate-400 mt-1">Add fresh produce from local farmers and track your delivery here.</p>
                  </div>
                ) : (
                  consumerOrders.map((ord) => {
                    const ordStatus = String(ord.status || 'pending').toLowerCase();
                    const isCancelled = ordStatus === 'cancelled';
                    const statusSteps = ['pending', 'packing', 'dispatched', 'delivered'];
                    const curStepIdx = Math.max(0, statusSteps.indexOf(ordStatus));
                    return (
                      <div key={ord.id} className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-xs font-black text-white tracking-wider">{ord.id}</span>
                            <p className="text-[10px] text-slate-400">{ord.created_at ? new Date(ord.created_at).toLocaleString() : ''}</p>
                          </div>
                          <span className={`text-[10px] font-bold uppercase px-2.5 py-1 rounded-full border flex items-center gap-1 ${
                            ordStatus === 'delivered' ? 'bg-green-500/15 text-green-400 border-green-500/30' :
                            ordStatus === 'dispatched' ? 'bg-blue-500/15 text-blue-400 border-blue-500/30' :
                            ordStatus === 'packing' ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' :
                            isCancelled ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                            'bg-slate-500/15 text-slate-300 border-slate-500/30'
                          }`}>
                            {ordStatus === 'delivered' ? <CheckCircle2 className="w-3 h-3" /> :
                             ordStatus === 'dispatched' ? <Truck className="w-3 h-3" /> :
                             ordStatus === 'packing' ? <PackageCheck className="w-3 h-3" /> :
                             isCancelled ? <XCircle className="w-3 h-3" /> :
                             <Clock className="w-3 h-3" />}
                            {ord.status || 'pending'}
                          </span>
                        </div>

                        {/* Status progress bar */}
                        {isCancelled ? (
                          <div className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/20 text-[10px] font-semibold text-red-300">
                            Order cancelled before dispatch · Fresh stock restored to market
                          </div>
                        ) : (
                          <div className="grid grid-cols-4 gap-1 pt-1">
                            {['Placed', 'Packing', 'On Way', 'Delivered'].map((label, idx) => (
                              <div key={label} className="space-y-1">
                                <div className={`h-1.5 rounded-full transition-all ${idx <= curStepIdx ? 'bg-green-500' : 'bg-slate-800'}`} />
                                <div className={`text-[9px] text-center font-bold ${idx <= curStepIdx ? 'text-green-400' : 'text-slate-600'}`}>{label}</div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="border-t border-white/5 pt-2 space-y-1.5">
                          {(ord.items || []).map((it: any, idx: number) => (
                            <div key={idx} className="flex justify-between text-xs">
                              <span className="text-slate-200">{getEmoji(it.vegetable)} {it.quantity}kg × {it.vegetable}</span>
                              <span className="font-bold text-white">₹{it.line_total}</span>
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-white/5 pt-2 text-[10px] text-slate-400 space-y-2">
                          <div className="flex justify-between">
                            <span>Deliver to: <b className="text-slate-200">{ord.delivery_address}</b></span>
                          </div>
                          <div className="flex justify-between items-center pt-1">
                            <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300 font-semibold">{ord.payment_method} · {ord.payment_status}</span>
                            <span className="text-sm font-black text-green-400">₹{ord.total_amount}</span>
                          </div>
                          {ordStatus === 'delivered' ? (
                            <div className="flex gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => handleReorder(ord)}
                                className="flex-1 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-md shadow-green-600/20"
                              >
                                <RotateCcw className="w-3.5 h-3.5" /> Reorder
                              </button>
                              <button
                                type="button"
                                onClick={() => { setIsOrdersOpen(false); setTrackedOrder(ord); }}
                                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-xs font-bold flex items-center justify-center gap-1 transition-all"
                                title="View Delivery Map"
                              >
                                <MapPin className="w-3.5 h-3.5" /> Details
                              </button>
                            </div>
                          ) : isCancelled ? (
                            <button
                              type="button"
                              onClick={() => handleReorder(ord)}
                              className="w-full mt-1 py-2 rounded-xl bg-green-600/20 hover:bg-green-600 text-green-300 hover:text-white border border-green-500/30 text-xs font-black flex items-center justify-center gap-1.5 transition-all"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Reorder Items
                            </button>
                          ) : (
                            <div className="flex gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => { setIsOrdersOpen(false); setTrackedOrder(ord); }}
                                className="flex-1 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-black flex items-center justify-center gap-1.5 transition-all"
                              >
                                <Navigation className="w-3.5 h-3.5" /> Track Live Rider on Map
                              </button>
                              {ordStatus === 'pending' && (
                                <button
                                  type="button"
                                  disabled={cancellingOrderId === ord.id}
                                  onClick={() => handleCancelOrder(ord.id)}
                                  className="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/30 text-xs font-bold flex items-center justify-center gap-1 transition-all disabled:opacity-50"
                                  title="Cancel order before packing"
                                >
                                  {cancellingOrderId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                                  Cancel
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <Suspense fallback={null}>
        <LiveDeliveryMap
          order={trackedOrder}
          isOpen={!!trackedOrder}
          onClose={() => setTrackedOrder(null)}
          onOrderDelivered={handleCompleteOrder}
        />
      </Suspense>

      <PriceTrendModal
        isOpen={trendModal.open}
        vegetable={trendModal.vegetable}
        district={trendModal.district}
        onClose={() => setTrendModal({ open: false, vegetable: '', district: '' })}
      />
    </>
  );
}
