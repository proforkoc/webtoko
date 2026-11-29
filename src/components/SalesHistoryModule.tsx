import React, { useState, useEffect, useMemo } from 'react';
import {
  History,
  Printer,
  Search,
  Trash2,
  AlertTriangle,
  X,
  CheckCircle2,
  ShoppingCart,
  Eye,
  RefreshCw,
  Building2,
  Sprout,
  Truck,
  CreditCard,
  Banknote,
  QrCode,
  Calendar,
  User,
  Phone,
  FileText,
} from 'lucide-react';
import { Sale } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useBodyScrollLock } from '../utils/scrollLock.ts';
import {
  getStoredSales,
  saveStoredSales,
  onTransactionDeleted,
  onDataUpdated,
  notifyTransactionDeleted,
} from '../utils/transactionSync.ts';
import { collection, getDocs, query, orderBy, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { SALES_COLLECTION } from '../services/cloudInventoryService.ts';

interface SalesHistoryModuleProps {
  onReprintSale: (sale: Sale) => void;
  onReprintDigital?: (tx: any) => void;
  onReprintService?: (order: any) => void;
}

export const SalesHistoryModule: React.FC<SalesHistoryModuleProps> = ({
  onReprintSale,
}) => {
  const { currentRole } = useAuth();
  const isOwner = currentRole === 'owner';

  const [sales, setSales] = useState<Sale[]>(() => getStoredSales() || []);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterPayment, setFilterPayment] = useState<string>('all');
  const [filterDelivery, setFilterDelivery] = useState<string>('all');

  // Detail Modal
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  // Delete Modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Kunci scroll body saat modal rincian atau modal konfirmasi hapus aktif
  useBodyScrollLock(Boolean(detailModalOpen || deleteModalOpen));

  const fetchSales = async () => {
    setLoading(true);
    try {
      // 1. Ambil data dari SQL Backend (sumber data yang sama persis dengan Laporan Keuangan)
      let backendSales: Sale[] | null = null;
      try {
        const res = await fetch('/api/sales');
        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = await res.json();
            if (Array.isArray(data)) {
              backendSales = data;
            }
          }
        }
      } catch (err) {
        console.warn('Notice loading /api/sales:', err);
      }

      // Fallback alias jika /api/sales belum termuat
      if (!backendSales) {
        try {
          const res = await fetch('/api/pos/sales');
          if (res.ok) {
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const data = await res.json();
              if (Array.isArray(data)) {
                backendSales = data;
              }
            }
          }
        } catch (err) {
          console.warn('Notice loading /api/pos/sales:', err);
        }
      }

      if (backendSales && backendSales.length > 0) {
        setSales(backendSales);
        saveStoredSales(backendSales);
        setLoading(false);
        return;
      }

      // 2. Try fetch from Firestore
      try {
        const q = query(collection(db, SALES_COLLECTION), orderBy('createdAt', 'desc'));
        const snap = await getDocs(q);
        if (snap && !snap.empty) {
          const list: Sale[] = [];
          snap.forEach((d) => list.push(d.data() as Sale));
          if (list.length > 0) {
            setSales(list);
            saveStoredSales(list);
            setLoading(false);
            return;
          }
        }
      } catch (err) {
        console.warn('Notice loading sales from Firestore:', err);
      }

      // 3. Fallback to localStorage
      const local = getStoredSales();
      if (local && local.length > 0) {
        setSales(local);
      } else if (backendSales) {
        setSales(backendSales);
      }
    } catch (err) {
      console.warn('Notice loading sales history:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSales();
    const unsubDel = onTransactionDeleted(() => fetchSales());
    const unsubUpd = onDataUpdated(() => fetchSales());
    return () => {
      unsubDel();
      unsubUpd();
    };
  }, []);

  // Filtered sales dengan normalisasi dan safe guard
  const filteredSales = useMemo(() => {
    return sales.filter((item) => {
      const q = search.toLowerCase().trim();
      const matchSearch =
        !q ||
        Boolean(item.invoiceNumber && item.invoiceNumber.toLowerCase().includes(q)) ||
        Boolean(item.customerName && item.customerName.toLowerCase().includes(q)) ||
        Boolean(item.customerPhone && item.customerPhone.toLowerCase().includes(q)) ||
        Boolean(item.notes && item.notes.toLowerCase().includes(q)) ||
        Boolean(item.deliveryAddress && item.deliveryAddress.toLowerCase().includes(q));

      const payMethod = String(item.paymentMethod || 'cash').toLowerCase();
      const matchPay = filterPayment === 'all' || payMethod === filterPayment.toLowerCase();

      const isDelivery = item.deliveryType === 'delivery' || Boolean(item.deliveryAddress);
      const matchDeliv =
        filterDelivery === 'all' ||
        (filterDelivery === 'delivery' && isDelivery) ||
        (filterDelivery === 'pickup' && !isDelivery);

      return matchSearch && matchPay && matchDeliv;
    });
  }, [sales, search, filterPayment, filterDelivery]);

  // Total stats
  const totalOmset = filteredSales.reduce((acc, curr) => acc + Number(curr.grandTotal || 0), 0);
  const totalCount = filteredSales.length;

  const handleOpenDetail = (sale: Sale) => {
    setSelectedSale(sale);
    setDetailModalOpen(true);
  };

  const handleOpenDelete = (sale: Sale) => {
    setSaleToDelete(sale);
    setDeleteModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!saleToDelete) return;
    setDeleting(true);

    try {
      // 1. Delete from backend if exists
      if (saleToDelete.id) {
        await fetch(`/api/sales/${saleToDelete.id}?invoice=${encodeURIComponent(saleToDelete.invoiceNumber)}`, { method: 'DELETE' }).catch(() => {});
      }

      // 2. Delete from Firestore
      try {
        await deleteDoc(doc(db, SALES_COLLECTION, saleToDelete.invoiceNumber));
      } catch {}

      // 3. Remove locally
      const updated = sales.filter((s) => s.invoiceNumber !== saleToDelete.invoiceNumber);
      setSales(updated);
      saveStoredSales(updated);
      notifyTransactionDeleted({
        category: 'pos',
        rawId: saleToDelete.id,
        invoiceNumber: saleToDelete.invoiceNumber,
        items: saleToDelete.items,
      });

      setDeleteModalOpen(false);
      setSaleToDelete(null);
    } catch (err) {
      console.error(err);
      alert('Gagal membatalkan transaksi.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-bold text-xs uppercase tracking-wider mb-1">
            <History className="w-4 h-4" />
            <span>Arsip Faktur & Penjualan</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Riwayat Struk & Faktur
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Catatan transaksi penjualan material bangunan & pupuk, cetak ulang struk thermal dan surat jalan armada.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchSales}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Segarkan Data</span>
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Total Transaksi Faktur</span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {totalCount} <span className="text-xs font-normal text-slate-400">Nota</span>
          </div>
          <span className="text-[11px] text-slate-400">Sesuai filter pencarian</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Total Omset Penjualan</span>
          <div className="text-2xl font-black text-indigo-700 font-mono mt-1">
            Rp {totalOmset.toLocaleString('id-ID')}
          </div>
          <span className="text-[11px] text-emerald-600 font-semibold">Omset material & pupuk</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-semibold text-slate-500">Pengiriman Armada</span>
          <div className="text-2xl font-black text-amber-600 mt-1">
            {sales.filter((s) => s.deliveryType === 'delivery' || s.deliveryAddress).length}{' '}
            <span className="text-xs font-normal text-slate-400">Pengiriman</span>
          </div>
          <span className="text-[11px] text-slate-400">Diantar armada toko</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari faktur, nama pembeli, no HP, alamat..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
          <select
            value={filterPayment}
            onChange={(e) => setFilterPayment(e.target.value)}
            className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="all">Semua Metode Pembayaran</option>
            <option value="cash">Tunai (Cash)</option>
            <option value="transfer">Transfer Bank</option>
            <option value="qris">QRIS / E-Wallet</option>
          </select>

          <select
            value={filterDelivery}
            onChange={(e) => setFilterDelivery(e.target.value)}
            className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 focus:ring-2 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="all">Semua Metode Kirim</option>
            <option value="delivery">Armada Toko (Kirim)</option>
            <option value="pickup">Ambil Sendiri di Toko</option>
          </select>
        </div>
      </div>

      {/* Sales List Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4">No. Faktur & Waktu</th>
                <th className="py-3.5 px-4">Pelanggan</th>
                <th className="py-3.5 px-4">Pengiriman</th>
                <th className="py-3.5 px-4">Metode Bayar</th>
                <th className="py-3.5 px-4 text-right">Total Transaksi</th>
                <th className="py-3.5 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400">
                    Memuat data riwayat struk penjualan...
                  </td>
                </tr>
              ) : filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400">
                    <p className="text-sm font-medium">Belum ada faktur penjualan yang sesuai filter.</p>
                    {(search || filterPayment !== 'all' || filterDelivery !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setFilterPayment('all');
                          setFilterDelivery('all');
                        }}
                        className="mt-3 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Kembalikan Filter ke "Semua"</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredSales.map((sale) => {
                  const isDeliv = sale.deliveryType === 'delivery' || Boolean(sale.deliveryAddress);

                  return (
                    <tr key={sale.invoiceNumber} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-indigo-700 font-mono">
                          {sale.invoiceNumber}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {new Date(sale.createdAt).toLocaleDateString('id-ID')} {new Date(sale.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{sale.customerName}</div>
                        {sale.customerPhone && (
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {sale.customerPhone}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {isDeliv ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
                            <Truck className="w-3.5 h-3.5" />
                            <span>Armada Toko</span>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-xs font-medium">
                            <span>Ambil di Toko</span>
                          </div>
                        )}
                        {sale.deliveryAddress && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[200px] mt-0.5">
                            {sale.deliveryAddress}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="font-bold uppercase text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                          {sale.paymentMethod || 'cash'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">
                        Rp {Number(sale.grandTotal).toLocaleString('id-ID')}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(sale)}
                            title="Lihat Rincian Faktur"
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onReprintSale(sale)}
                            title="Cetak Ulang Struk Thermal"
                            className="p-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => handleOpenDelete(sale)}
                              title="Batalkan / Hapus Transaksi"
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail Modal */}
      {detailModalOpen && selectedSale && (
        <div
          data-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailModalOpen(false);
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget && e.cancelable) e.preventDefault();
            e.stopPropagation();
          }}
          onWheel={(e) => {
            if (e.target === e.currentTarget && e.cancelable) e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 backdrop-blur-sm p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95"
          >
            {/* Pinned Header */}
            <div className="flex-shrink-0 flex items-center justify-between p-5 pb-3.5 border-b border-slate-100 bg-white">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Rincian Faktur #{selectedSale.invoiceNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  {new Date(selectedSale.createdAt).toLocaleString('id-ID')}
                </p>
              </div>
              <button
                onClick={() => setDetailModalOpen(false)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Pelanggan:</span>
                  <span className="font-bold text-slate-900">{selectedSale.customerName}</span>
                </div>
                {selectedSale.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">No. HP:</span>
                    <span className="font-mono">{selectedSale.customerPhone}</span>
                  </div>
                )}
                {selectedSale.deliveryAddress && (
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="text-slate-500">Tujuan Kirim:</span>
                    <span className="font-semibold text-slate-800 text-right">{selectedSale.deliveryAddress}</span>
                  </div>
                )}
              </div>

              {/* Items List */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700 text-[11px] uppercase">
                  Daftar Material & Pupuk
                </div>
                <div className="divide-y divide-slate-100 p-2 space-y-1">
                  {selectedSale.items && selectedSale.items.length > 0 ? (
                    selectedSale.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between items-center py-1">
                        <div>
                          <div className="font-bold text-slate-900">{it.productName}</div>
                          <div className="text-[10px] text-slate-500">
                            {it.quantity} {it.unit || ''} x Rp {it.sellingPrice.toLocaleString('id-ID')}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-slate-900">
                          Rp {it.subtotal.toLocaleString('id-ID')}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-2 text-slate-400">Tidak ada rincian item</div>
                  )}
                </div>
              </div>

              {/* Totals */}
              <div className="space-y-1 pt-1 font-medium">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span className="font-mono">Rp {selectedSale.subtotal.toLocaleString('id-ID')}</span>
                </div>
                {selectedSale.discount > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <span>Diskon:</span>
                    <span className="font-mono">-Rp {selectedSale.discount.toLocaleString('id-ID')}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-sm text-slate-900 pt-1 border-t border-slate-200">
                  <span>Grand Total:</span>
                  <span className="font-mono text-indigo-700">Rp {selectedSale.grandTotal.toLocaleString('id-ID')}</span>
                </div>
              </div>
            </div>

            {/* Pinned Footer */}
            <div className="flex-shrink-0 p-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailModalOpen(false);
                  onReprintSale(selectedSale);
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Struk Thermal</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && saleToDelete && (
        <div
          data-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteModalOpen(false);
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget && e.cancelable) e.preventDefault();
            e.stopPropagation();
          }}
          onWheel={(e) => {
            if (e.target === e.currentTarget && e.cancelable) e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-center text-slate-900">
              Batalkan Faktur #{saleToDelete.invoiceNumber}?
            </h3>
            <p className="text-xs text-slate-500 text-center mt-1">
              Tindakan ini akan membatalkan transaksi dan mengembalikan stok barang ke gudang.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                {deleting ? 'Menghapus...' : 'Ya, Batalkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
