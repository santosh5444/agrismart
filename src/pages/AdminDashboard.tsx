import { useState, useEffect } from 'react';
import api from '../api';
import {
  ShieldCheck, Lock, IndianRupee, TrendingUp, Users, Package,
  RefreshCw, LogOut, Loader2, CheckCircle2, Clock, Truck, PackageCheck, MapPin, Plus, Trash2, XCircle
} from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';

export default function AdminDashboard() {
  const [adminToken, setAdminToken] = useState<string>(
    () => sessionStorage.getItem('agrismart_admin_token') || ''
  );
  const [passkey, setPasskey] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'farmers' | 'districts' | 'drivers' | 'rates'>('orders');
  const [newDriver, setNewDriver] = useState({ name: '', mobile: '', vehicle: '', district: 'Guntur', password: '' });
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [settlingFarmerId, setSettlingFarmerId] = useState<string | null>(null);
  const [settlingDriverId, setSettlingDriverId] = useState<string | null>(null);
  const [retrainingModel, setRetrainingModel] = useState(false);
  const [vegList, setVegList] = useState<string[]>([]);
  const [districtList, setDistrictList] = useState<string[]>([]);
  const [overrideForm, setOverrideForm] = useState({ vegetable: 'Tomato', district: 'All Districts', price: '', note: '' });
  const [savingOverride, setSavingOverride] = useState(false);
  const [hubFilter, setHubFilter] = useState<string>('All Hubs');

  const fetchOverview = async (tokenOverride?: string) => {
    const tok = tokenOverride || adminToken;
    if (!tok) return;
    setLoading(true);
    try {
      const res = await api.get('/admin/overview', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.data.success) {
        setData(res.data);
      } else {
        sessionStorage.removeItem('agrismart_admin_token');
        setAdminToken('');
        toast.error(res.data.message || 'Admin session expired');
      }
    } catch {
      toast.error('Failed to load hub analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminToken) {
      fetchOverview(adminToken);
      Promise.all([api.get('/vegetables-list'), api.get('/districts')])
        .then(([vRes, dRes]) => {
          if (vRes.data.success) setVegList(vRes.data.vegetables || []);
          if (dRes.data.success) setDistrictList((dRes.data.districts || []).map((d: any) => d.district));
        })
        .catch(() => {});
    }
  }, [adminToken]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passkey.trim()) return;
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await api.post('/admin/login', { passkey: passkey.trim() });
      if (res.data.success && res.data.token) {
        sessionStorage.setItem('agrismart_admin_token', res.data.token);
        setAdminToken(res.data.token);
        setPasskey('');
        toast.success('Admin Hub unlocked');
      } else {
        setAuthError(res.data.message || 'Invalid passkey');
      }
    } catch {
      setAuthError('Server error while unlocking admin view');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLock = () => {
    sessionStorage.removeItem('agrismart_admin_token');
    setAdminToken('');
    setData(null);
  };

  if (!adminToken) {
    return (
      <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
        <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />
        <div className="w-full max-w-md rounded-3xl glass border-emerald-500/25 p-7 shadow-2xl space-y-5 animate-scale-in">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30">
              <ShieldCheck className="w-7 h-7 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-xl font-black text-white">AgriSmart Admin Hub</h1>
              <p className="text-xs text-slate-400">Net profit, farmer payouts &amp; hub settlements</p>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 font-semibold">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                Admin Passkey
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-emerald-400/70" />
                <input
                  type="password"
                  required
                  placeholder="Enter admin passkey"
                  value={passkey}
                  onChange={(e) => setPasskey(e.target.value)}
                  className="input-dark input-with-icon"
                />
              </div>
              <p className="text-[10px] text-slate-500">
                Restricted to authorized AgriSmart hub administrators.
              </p>
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3.5 rounded-xl font-black text-white bg-emerald-600 hover:bg-emerald-500 transition-all shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Unlock Mediator Dashboard
            </button>
          </form>
        </div>
      </div>
    );
  }

  const summary = data?.summary || {};
  const recentOrders = data?.recent_orders || [];
  const farmerSettlements = data?.farmer_settlements || [];
  const districtStats = data?.district_stats || [];
  const drivers = data?.drivers || [];
  const payoutHistory = data?.payout_history || [];
  const driverPayoutHistory = data?.driver_payout_history || [];
  const priceOverrides = data?.price_overrides || [];

  const filteredOrders = hubFilter === 'All Hubs'
    ? recentOrders
    : recentOrders.filter((o: any) => o.consumer_district === hubFilter || o.pickup_district === hubFilter);
  const filteredDrivers = hubFilter === 'All Hubs'
    ? drivers
    : drivers.filter((d: any) => d.district === hubFilter);

  const handleSettleDriver = async (drv: any) => {
    if (!drv?.balance_due || drv.balance_due <= 0) return;
    setSettlingDriverId(drv.id);
    try {
      const res = await api.post(
        '/admin/driver-settlements',
        {
          driver_id: drv.id,
          driver_name: drv.name,
          amount: drv.balance_due,
          reference: 'Driver UPI / Cash Payout',
        },
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      if (res.data.success) {
        toast.success(`Settled ₹${drv.balance_due} to driver ${drv.name}`);
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not record driver payout');
      }
    } catch {
      toast.error('Server error recording driver payout');
    } finally {
      setSettlingDriverId(null);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    const rate = parseFloat(overrideForm.price);
    if (!overrideForm.vegetable || isNaN(rate) || rate <= 0) {
      toast.error('Enter a valid positive farmer rate (₹/kg)');
      return;
    }
    setSavingOverride(true);
    try {
      const res = await api.post(
        '/admin/price-overrides',
        {
          vegetable: overrideForm.vegetable,
          district: overrideForm.district || 'All Districts',
          price: rate,
          note: overrideForm.note,
        },
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      if (res.data.success) {
        toast.success(`Live Hub rate updated: ${overrideForm.vegetable} (${overrideForm.district}) -> ₹${rate}/kg`);
        setOverrideForm((prev) => ({ ...prev, price: '', note: '' }));
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not save rate override');
      }
    } catch {
      toast.error('Server error saving price override');
    } finally {
      setSavingOverride(false);
    }
  };

  const handleDeleteOverride = async (overrideKey: string) => {
    try {
      const res = await api.delete(`/admin/price-overrides/${encodeURIComponent(overrideKey)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.data.success) {
        toast.success('Reverted to AI & market dataset rate');
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not remove override');
      }
    } catch {
      toast.error('Failed to revert rate override');
    }
  };

  const handleSettleFarmer = async (f: any) => {
    if (!f?.balance_due || f.balance_due <= 0) return;
    setSettlingFarmerId(f.farmer_id);
    try {
      const res = await api.post(
        '/admin/settlements',
        {
          farmer_id: f.farmer_id,
          farmer_name: f.farmer_name,
          amount: f.balance_due,
          reference: 'UPI / Bank Settlement',
        },
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      if (res.data.success) {
        toast.success(`Settled ₹${f.balance_due} to ${f.farmer_name}`);
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not record settlement');
      }
    } catch {
      toast.error('Server error recording settlement');
    } finally {
      setSettlingFarmerId(null);
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingDriver(true);
    try {
      const res = await api.post('/admin/drivers', newDriver, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.data.success) {
        toast.success(`Driver ${newDriver.name} created!`);
        setNewDriver({ name: '', mobile: '', vehicle: '', district: 'Guntur', password: '' });
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not add driver');
      }
    } catch {
      toast.error('Server error creating driver');
    } finally {
      setCreatingDriver(false);
    }
  };

  const handleDeleteDriver = async (driverId: string) => {
    try {
      const res = await api.delete(`/admin/drivers/${encodeURIComponent(driverId)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.data.success) {
        toast.success('Driver removed');
        fetchOverview();
      }
    } catch {
      toast.error('Failed to delete driver');
    }
  };

  const handleDriverStatus = async (driverId: string, status: 'approved' | 'rejected') => {
    try {
      const res = await api.put(
        `/admin/drivers/${encodeURIComponent(driverId)}/status`,
        { status },
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      if (res.data.success) {
        toast.success(status === 'approved' ? 'Driver approved!' : 'Driver declined');
        fetchOverview();
      } else {
        toast.error(res.data.message || 'Could not update status');
      }
    } catch {
      toast.error('Failed to update driver status');
    }
  };

  const handleRetrainModel = async () => {
    setRetrainingModel(true);
    try {
      const res = await api.post('/train-model', {}, { headers: { Authorization: `Bearer ${adminToken}` } });
      if (res.data.success) {
        toast.success(res.data.message || 'AI model retrained!');
      } else {
        toast.error(res.data.message || 'Retrain failed');
      }
    } catch {
      toast.error('Failed to retrain AI model');
    } finally {
      setRetrainingModel(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 space-y-6">
      <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl glass border-emerald-500/30 shadow-lg">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-white">Mediator Profit &amp; Settlement Hub</h1>
            <p className="text-xs text-slate-400">
              {summary.registered_farmers || 0} farmers · {summary.registered_consumers || 0} consumers · {summary.total_stock_kg || 0} kg active stock
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={hubFilter}
            onChange={(e) => setHubFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-900/90 border border-white/15 text-xs font-bold text-white outline-none"
            title="Filter view by Store Hub"
          >
            <option value="All Hubs">All {districtList.length || 12} Store Hubs</option>
            {districtList.map((d) => (
              <option key={d} value={d}>📍 {d} Hub</option>
            ))}
          </select>
          <button
            type="button"
            disabled={retrainingModel}
            onClick={handleRetrainModel}
            className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-black flex items-center gap-1.5 transition-all disabled:opacity-50"
          >
            {retrainingModel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5" />}
            {retrainingModel ? 'Retraining...' : 'Retrain AI'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchOverview()}
            className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-1.5 transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleLock}
            className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl glass border-emerald-500/30">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            <span>AgriSmart Net Profit</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-3xl font-black text-emerald-400 mt-2">₹{summary.total_hub_margin ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-1">Spread + ₹{summary.total_platform_fees ?? 0} platform fees</p>
        </div>

        <div className="p-5 rounded-2xl glass border-blue-500/25">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-blue-300">
            <span>Farmer Settlements</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <p className="text-3xl font-black text-white mt-2">₹{summary.total_farmer_payout ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-1">
            ₹{summary.total_settled_payout ?? 0} settled · <span className="text-amber-300 font-semibold">₹{summary.total_balance_due ?? 0} due</span>
          </p>
        </div>

        <div className="p-5 rounded-2xl glass border-amber-500/25">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <span>Gross Order Value</span>
            <IndianRupee className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-3xl font-black text-white mt-2">₹{summary.gross_sales ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-1">Incl. ₹{summary.total_delivery_fees ?? 0} delivery fees</p>
        </div>

        <div className="p-5 rounded-2xl glass border-white/10">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-300">
            <span>Order Volume</span>
            <Package className="w-4 h-4 text-purple-400" />
          </div>
          <p className="text-3xl font-black text-white mt-2">{summary.total_orders ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-1">
            {summary.delivered_orders ?? 0} delivered · {summary.active_orders ?? 0} active{summary.cancelled_orders ? ` · ${summary.cancelled_orders} cancelled` : ''}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap p-1.5 rounded-2xl bg-slate-900/70 border border-white/10 gap-1">
        {[
          { id: 'orders', label: `Recent Orders (${filteredOrders.length})` },
          { id: 'farmers', label: `Farmer Settlements (${farmerSettlements.length})` },
          { id: 'rates', label: `Market Rates (${priceOverrides.length})` },
          { id: 'districts', label: `District Hubs (${districtStats.length})` },
          {
            id: 'drivers',
            label: `Drivers (${filteredDrivers.length})${summary.pending_drivers ? ` · ${summary.pending_drivers} Pending` : ''}`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all ${
              activeTab === tab.id
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {loading && !data ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
          <p className="text-xs text-slate-400">Loading hub accounting...</p>
        </div>
      ) : activeTab === 'orders' ? (
        <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
          {filteredOrders.length === 0 ? (
            <div className="p-14 text-center text-sm text-slate-400">
              {hubFilter === 'All Hubs' ? 'No orders placed yet.' : `No orders for ${hubFilter} Hub yet.`}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="p-4">Order</th>
                    <th className="p-4">Customer / Area</th>
                    <th className="p-4">Items</th>
                    <th className="p-4 text-right">Buyer Paid</th>
                    <th className="p-4 text-right">Farmer Cost</th>
                    <th className="p-4 text-right text-emerald-300">Hub Profit</th>
                    <th className="p-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredOrders.map((o: any) => (
                    <tr key={o.id} className="hover:bg-white/5 transition-colors">
                      <td className="p-4 font-black text-white whitespace-nowrap">{o.id}</td>
                      <td className="p-4">
                        <div className="font-semibold text-white">{o.consumer_name}</div>
                        <div className="text-[10px] text-slate-400">
                          📍 {o.pickup_district && o.pickup_district !== o.consumer_district
                            ? `${o.pickup_district} Hub → ${o.consumer_district}`
                            : o.consumer_district}
                          {typeof o.distance_km === 'number' && o.distance_km > 0 ? ` (${o.distance_km} km)` : ''}
                        </div>
                      </td>
                      <td className="p-4 text-slate-300 max-w-xs truncate" title={o.items_summary}>
                        {o.items_summary}
                      </td>
                      <td className="p-4 text-right font-bold text-white">₹{o.total_amount}</td>
                      <td className="p-4 text-right text-blue-300 font-semibold">₹{o.farmer_payout}</td>
                      <td className="p-4 text-right font-black text-emerald-400">₹{o.hub_margin}</td>
                      <td className="p-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                          o.status === 'delivered' ? 'bg-green-500/15 text-green-400 border-green-500/30' :
                          o.status === 'dispatched' ? 'bg-blue-500/15 text-blue-400 border-blue-500/30' :
                          o.status === 'packing' ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' :
                          o.status === 'cancelled' ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                          'bg-slate-500/15 text-slate-300 border-slate-500/30'
                        }`}>
                          {o.status === 'delivered' ? <CheckCircle2 className="w-3 h-3" /> :
                           o.status === 'dispatched' ? <Truck className="w-3 h-3" /> :
                           o.status === 'packing' ? <PackageCheck className="w-3 h-3" /> :
                           o.status === 'cancelled' ? <XCircle className="w-3 h-3" /> :
                           <Clock className="w-3 h-3" />}
                          {o.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'farmers' ? (
        <div className="space-y-5">
          <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
            {farmerSettlements.length === 0 ? (
              <div className="p-14 text-center text-sm text-slate-400">No farmer settlements recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="p-4">Farmer</th>
                      <th className="p-4 text-right">Orders</th>
                      <th className="p-4 text-right">Kg</th>
                      <th className="p-4 text-right">Delivered</th>
                      <th className="p-4 text-right">In-Progress</th>
                      <th className="p-4 text-right text-emerald-300">Settled</th>
                      <th className="p-4 text-right text-amber-300">Balance Due</th>
                      <th className="p-4 text-right">Settlement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {farmerSettlements.map((f: any) => (
                      <tr key={f.farmer_id} className="hover:bg-white/5 transition-colors">
                        <td className="p-4 font-bold text-white">{f.farmer_name}</td>
                        <td className="p-4 text-right text-slate-300">{f.orders}</td>
                        <td className="p-4 text-right text-slate-300">{f.kg_sold} kg</td>
                        <td className="p-4 text-right text-white font-bold">₹{f.delivered_earned}</td>
                        <td className="p-4 text-right text-slate-400 font-semibold">₹{f.pending_earned}</td>
                        <td className="p-4 text-right text-emerald-400 font-bold">₹{f.settled_amount ?? 0}</td>
                        <td className="p-4 text-right font-black text-amber-300">₹{f.balance_due ?? 0}</td>
                        <td className="p-4 text-right">
                          {(f.balance_due ?? 0) > 0 ? (
                            <button
                              type="button"
                              disabled={settlingFarmerId === f.farmer_id}
                              onClick={() => handleSettleFarmer(f)}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black transition-all disabled:opacity-50"
                            >
                              {settlingFarmerId === f.farmer_id ? 'Settling...' : `Mark Settled (₹${f.balance_due})`}
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Cleared
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {payoutHistory.length > 0 && (
            <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 bg-white/5 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">Recent Settlement Payouts</h3>
                <span className="text-[11px] text-slate-400">{payoutHistory.length} recorded</span>
              </div>
              <div className="divide-y divide-white/5">
                {payoutHistory.map((p: any) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs hover:bg-white/5">
                    <div>
                      <span className="font-black text-white">{p.farmer_name}</span>
                      <span className="text-slate-500 ml-2 text-[11px]">{p.id} · {p.reference || 'Settlement'}</span>
                      <div className="text-[10px] text-slate-500">{p.settled_at ? new Date(p.settled_at).toLocaleString() : ''}</div>
                    </div>
                    <span className="font-black text-emerald-400 text-sm">+ ₹{p.amount}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'districts' ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {districtStats.length === 0 ? (
            <div className="col-span-full p-14 rounded-3xl glass border-white/10 text-center text-sm text-slate-400">
              No district order activity yet.
            </div>
          ) : (
            districtStats.map((d: any) => (
              <div key={d.district} className="p-5 rounded-2xl glass border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-black text-white flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-400" /> {d.district}
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/5 text-slate-300">
                    {d.orders} orders
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5 text-xs">
                  <div>
                    <p className="text-[10px] text-slate-400">Volume</p>
                    <p className="font-bold text-white">{d.kg_sold} kg</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400">Sales</p>
                    <p className="font-bold text-white">₹{d.gross_sales}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-emerald-300">Profit</p>
                    <p className="font-black text-emerald-400">₹{d.hub_margin}</p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {activeTab === 'rates' && (
        <div className="space-y-5">
          <div className="p-6 rounded-3xl glass border-emerald-500/20 space-y-4">
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <IndianRupee className="w-5 h-5 text-emerald-400" /> Daily Market Spike Override
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Override today&apos;s equal farmer pay rate when real-world mandi prices suddenly spike or drop. Updates Farmer Portal, Customer Storefront, and Checkout immediately.
              </p>
            </div>
            <form onSubmit={handleSaveOverride} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                value={overrideForm.vegetable}
                onChange={(e) => setOverrideForm({ ...overrideForm, vegetable: e.target.value })}
                className="input-dark text-xs"
              >
                {(vegList.length > 0 ? vegList : ['Tomato', 'Onion', 'Potato', 'Green Chilli', 'Brinjal', 'Okra', 'Cabbage', 'Cauliflower']).map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
              <select
                value={overrideForm.district}
                onChange={(e) => setOverrideForm({ ...overrideForm, district: e.target.value })}
                className="input-dark text-xs"
              >
                <option value="All Districts">All Districts (Statewide)</option>
                {districtList.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <input
                type="number"
                step="any"
                min="1"
                required
                placeholder="Farmer Pay ₹/kg (e.g. 75)"
                value={overrideForm.price}
                onChange={(e) => setOverrideForm({ ...overrideForm, price: e.target.value })}
                className="input-dark text-xs"
              />
              <input
                type="text"
                placeholder="Reason (e.g. Rain supply spike)"
                value={overrideForm.note}
                onChange={(e) => setOverrideForm({ ...overrideForm, note: e.target.value })}
                className="input-dark text-xs"
              />
              <button
                type="submit"
                disabled={savingOverride}
                className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {savingOverride ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Apply Rate
              </button>
            </form>
            {Number(overrideForm.price) > 0 && (
              <p className="text-[11px] text-emerald-300 font-semibold">
                Preview: Farmers earn <b>₹{Math.round(Number(overrideForm.price))}/kg</b> · Consumers pay{' '}
                <b>₹{Math.round(Number(overrideForm.price)) + Math.max(3, Math.round(Math.round(Number(overrideForm.price)) * 0.12))}/kg</b>
              </p>
            )}
          </div>

          <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
            {priceOverrides.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-400">
                No active price overrides. All crops currently follow the AI + Market dataset rate.
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {priceOverrides.map((ov: any) => {
                  const base = Math.max(1, Math.round(Number(ov.price || 0)));
                  const retail = base + Math.max(3, Math.round(base * 0.12));
                  return (
                    <div key={ov.key} className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-white/5">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-white text-sm">{ov.vegetable}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                            📍 {ov.district}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {ov.note || 'Manual spike override'} · {ov.updated_at ? new Date(ov.updated_at).toLocaleString() : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="text-sm font-black text-emerald-400">Farmer: ₹{ov.price}/kg</div>
                          <div className="text-[10px] text-slate-400">Storefront: ₹{retail}/kg</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteOverride(ov.key)}
                          className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/25 text-xs font-bold flex items-center gap-1"
                          title="Revert to AI rate"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Revert
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {driverPayoutHistory.length > 0 && (
            <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 bg-white/5 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">Recent Driver Payouts</h3>
                <span className="text-[11px] text-slate-400">{driverPayoutHistory.length} recorded</span>
              </div>
              <div className="divide-y divide-white/5">
                {driverPayoutHistory.map((p: any) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs hover:bg-white/5">
                    <div>
                      <span className="font-black text-white">{p.driver_name}</span>
                      <span className="text-slate-500 ml-2 text-[11px]">{p.id} · {p.reference || 'Driver Payout'}</span>
                      <div className="text-[10px] text-slate-500">{p.settled_at ? new Date(p.settled_at).toLocaleString() : ''}</div>
                    </div>
                    <span className="font-black text-emerald-400 text-sm">+ ₹{p.amount}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'drivers' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl glass border-white/10">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Driver Earnings (₹30/trip)</p>
              <p className="text-2xl font-black text-white mt-1">₹{summary.total_driver_earned ?? 0}</p>
            </div>
            <div className="p-4 rounded-2xl glass border-emerald-500/25">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Driver Payouts Settled</p>
              <p className="text-2xl font-black text-emerald-400 mt-1">₹{summary.total_driver_settled ?? 0}</p>
            </div>
            <div className="p-4 rounded-2xl glass border-amber-500/25">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Driver Balance Due</p>
              <p className="text-2xl font-black text-amber-300 mt-1">₹{summary.total_driver_due ?? 0}</p>
            </div>
          </div>

          <div className="p-6 rounded-3xl glass border-amber-500/20 space-y-4">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Truck className="w-5 h-5 text-amber-400" /> Add Delivery Partner
            </h3>
            <form onSubmit={handleCreateDriver} className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                required
                placeholder="Driver Name"
                value={newDriver.name}
                onChange={(e) => setNewDriver({ ...newDriver, name: e.target.value })}
                className="input-dark text-xs"
              />
              <input
                type="text"
                required
                placeholder="Mobile Number"
                value={newDriver.mobile}
                onChange={(e) => setNewDriver({ ...newDriver, mobile: e.target.value })}
                className="input-dark text-xs"
              />
              <input
                type="text"
                placeholder="Vehicle (AP-07-...)"
                value={newDriver.vehicle}
                onChange={(e) => setNewDriver({ ...newDriver, vehicle: e.target.value })}
                className="input-dark text-xs"
              />
              <input
                type="text"
                placeholder="District (e.g. Guntur)"
                value={newDriver.district}
                onChange={(e) => setNewDriver({ ...newDriver, district: e.target.value })}
                className="input-dark text-xs"
              />
              <input
                type="password"
                required
                minLength={4}
                placeholder="Password"
                value={newDriver.password}
                onChange={(e) => setNewDriver({ ...newDriver, password: e.target.value })}
                className="input-dark text-xs"
              />
              <button
                type="submit"
                disabled={creatingDriver}
                className="py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {creatingDriver ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Add Driver
              </button>
            </form>
            <p className="text-[11px] text-slate-400">
              Anyone can apply at <code className="text-amber-300">/driver</code>, and their account stays <b>Pending</b> until you click <b>Accept</b> below (drivers added directly here are approved immediately).
            </p>
          </div>

          <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
            {filteredDrivers.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-400">
                {hubFilter === 'All Hubs' ? 'No delivery partners registered yet.' : `No drivers assigned to ${hubFilter} Hub yet.`}
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {filteredDrivers.map((drv: any) => (
                  <div key={drv.id} className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-white/5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white text-sm">{drv.name}</span>
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                          drv.status === 'pending'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : drv.status === 'rejected'
                            ? 'bg-red-500/15 text-red-300 border-red-500/35'
                            : 'bg-green-500/15 text-green-400 border-green-500/35'
                        }`}>
                          {drv.status === 'pending' ? '⏳ Pending Approval' : drv.status === 'rejected' ? 'Rejected' : 'Approved'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        📞 {drv.mobile} · 🛵 {drv.vehicle} · 📍 {drv.district}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-1 flex flex-wrap items-center gap-2">
                        <span>Trips: <b>{drv.delivered_trips ?? 0}</b> done</span>
                        <span>·</span>
                        <span>Earned: <b className="text-white">₹{drv.earned_amount ?? 0}</b></span>
                        <span>·</span>
                        <span>Settled: <b className="text-emerald-400">₹{drv.settled_amount ?? 0}</b></span>
                        <span>·</span>
                        <span>Due: <b className="text-amber-300">₹{drv.balance_due ?? 0}</b></span>
                        {(drv.cod_collected ?? 0) > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-blue-300">COD Cash: <b>₹{drv.cod_collected}</b></span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {(drv.balance_due ?? 0) > 0 ? (
                        <button
                          type="button"
                          disabled={settlingDriverId === drv.id}
                          onClick={() => handleSettleDriver(drv)}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition-all disabled:opacity-50"
                        >
                          {settlingDriverId === drv.id ? 'Paying...' : `Mark Settled (₹${drv.balance_due})`}
                        </button>
                      ) : (drv.earned_amount ?? 0) > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 px-2">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Cleared
                        </span>
                      ) : null}
                      {drv.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleDriverStatus(drv.id, 'approved')}
                          className="px-3 py-1.5 rounded-xl bg-green-600 hover:bg-green-500 text-white text-xs font-black transition-all"
                        >
                          Accept
                        </button>
                      )}
                      {drv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleDriverStatus(drv.id, 'rejected')}
                          className="px-3 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-bold transition-all"
                        >
                          Reject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteDriver(drv.id)}
                        className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20"
                        title="Remove Driver"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {driverPayoutHistory.length > 0 && (
            <div className="rounded-3xl glass border-white/10 overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 bg-white/5 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">Recent Driver Payouts</h3>
                <span className="text-[11px] text-slate-400">{driverPayoutHistory.length} recorded</span>
              </div>
              <div className="divide-y divide-white/5">
                {driverPayoutHistory.map((p: any) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs hover:bg-white/5">
                    <div>
                      <span className="font-black text-white">{p.driver_name}</span>
                      <span className="text-slate-500 ml-2 text-[11px]">{p.id} · {p.reference || 'Driver Payout'}</span>
                      <div className="text-[10px] text-slate-500">{p.settled_at ? new Date(p.settled_at).toLocaleString() : ''}</div>
                    </div>
                    <span className="font-black text-emerald-400 text-sm">+ ₹{p.amount}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
