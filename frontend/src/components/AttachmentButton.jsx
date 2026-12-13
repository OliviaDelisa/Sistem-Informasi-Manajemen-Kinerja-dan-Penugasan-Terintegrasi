import React, { useState, useEffect } from 'react';
import {
  fetchPenugasanAttachmentBlob,
  downloadPenugasanAttachment,
  fetchRiwayatBuktiBlob,
  downloadRiwayatBukti,
  triggerBlobDownload,
} from '../services/penugasanApi';

function formatFileSize(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Komponen aksi lampiran penugasan (#82) dengan 2 opsi terpisah:
 * 1. Preview (membuka modal pratinjau langsung untuk PDF, Gambar, Word .docx, dan Excel .xlsx/.xls)
 * 2. Unduh (mengunduh file langsung ke perangkat)
 */
export default function AttachmentButton({
  assignmentId,
  riwayatId = null,
  userId,
  attachmentName,
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [docxHtml, setDocxHtml] = useState('');
  const [excelSheets, setExcelSheets] = useState([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingDownload, setLoadingDownload] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    return () => {
      if (previewData?.blobUrl) {
        URL.revokeObjectURL(previewData.blobUrl);
      }
    };
  }, [previewData]);

  const handleClosePreview = () => {
    if (previewData?.blobUrl) {
      URL.revokeObjectURL(previewData.blobUrl);
    }
    setPreviewData(null);
    setDocxHtml('');
    setExcelSheets([]);
    setActiveSheetIdx(0);
    setPreviewOpen(false);
  };

  const handlePreview = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg('');
    setDocxHtml('');
    setExcelSheets([]);
    setActiveSheetIdx(0);
    setLoadingPreview(true);
    try {
      const data = riwayatId
        ? await fetchRiwayatBuktiBlob(riwayatId, userId)
        : await fetchPenugasanAttachmentBlob(assignmentId, userId);
      const lowerName = (attachmentName || '').toLowerCase();
      const ct = (data.contentType || '').toLowerCase();

      const isDocx =
        lowerName.endsWith('.docx') ||
        ct.includes('wordprocessingml.document');
      const isExcel =
        lowerName.endsWith('.xlsx') ||
        lowerName.endsWith('.xls') ||
        ct.includes('spreadsheetml') ||
        ct.includes('ms-excel');

      if (isDocx) {
        try {
          const mammoth = await import('mammoth/mammoth.browser');
          const arrayBuffer = await data.blob.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer });
          setDocxHtml(result.value || '<p>(Dokumen kosong)</p>');
        } catch (parseErr) {
          console.error('Gagal merender preview DOCX:', parseErr);
          setDocxHtml('');
        }
      } else if (isExcel) {
        try {
          const XLSX = await import('xlsx');
          const arrayBuffer = await data.blob.arrayBuffer();
          const workbook = XLSX.read(arrayBuffer, { type: 'array' });
          const sheets = workbook.SheetNames.map((name) => ({
            name,
            html: XLSX.utils.sheet_to_html(workbook.Sheets[name]),
          }));
          setExcelSheets(sheets);
        } catch (parseErr) {
          console.error('Gagal merender preview Excel:', parseErr);
          setExcelSheets([]);
        }
      }

      setPreviewData({ ...data, isDocx, isExcel });
      setPreviewOpen(true);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat pratinjau dokumen.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleDownload = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg('');
    setLoadingDownload(true);
    try {
      if (riwayatId) {
        await downloadRiwayatBukti(riwayatId, userId, attachmentName);
      } else {
        await downloadPenugasanAttachment(assignmentId, userId, attachmentName);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengunduh dokumen lampiran.');
    } finally {
      setLoadingDownload(false);
    }
  };

  const displayName = attachmentName || `lampiran-penugasan-${assignmentId}`;

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50/80 border border-emerald-200 text-[11px]">
        <span className="font-semibold text-slate-800 max-w-[200px] truncate" title={displayName}>
          📎 {displayName}
        </span>
        <span className="text-emerald-300">|</span>
        <button
          type="button"
          onClick={handlePreview}
          disabled={loadingPreview}
          className="px-2 py-0.5 rounded bg-white border border-emerald-300 text-[#0F5132] font-bold hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
        >
          {loadingPreview ? 'Memuat...' : '👁 Preview'}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={loadingDownload}
          className="px-2 py-0.5 rounded bg-[#0F5132] text-white font-bold hover:bg-[#14532D] cursor-pointer disabled:opacity-60"
        >
          {loadingDownload ? 'Mengunduh...' : '⬇ Unduh'}
        </button>
      </div>

      {errorMsg && (
        <span className="text-[10.5px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
          ⚠️ {errorMsg}
        </span>
      )}

      {/* Modal Preview Dokumen Lampiran */}
      {previewOpen && previewData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-4"
          onClick={handleClosePreview}
        >
          <div
            className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal Preview */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 bg-white shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 truncate">
                  Pratinjau Dokumen: {displayName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {previewData.isDocx
                    ? 'Dokumen Microsoft Word (.docx)'
                    : previewData.isExcel
                    ? 'Spreadsheet Microsoft Excel'
                    : previewData.contentType}
                  {previewData.size ? ` · ${formatFileSize(previewData.size)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewData.isPreviewable && (
                  <button
                    type="button"
                    onClick={() =>
                      window.open(previewData.blobUrl, '_blank', 'noopener,noreferrer')
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    ↗ Tab Baru
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => triggerBlobDownload(previewData.blobUrl, displayName)}
                  className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] cursor-pointer"
                >
                  ⬇ Unduh File
                </button>
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Area Preview Konten */}
            <div className="flex-1 bg-slate-100 overflow-auto min-h-[420px]">
              {previewData.isPdf ? (
                <iframe
                  src={previewData.blobUrl}
                  title={`Preview ${displayName}`}
                  className="w-full h-[72vh] border-0 bg-white"
                />
              ) : previewData.isImage ? (
                <div className="p-4 flex items-center justify-center min-h-[420px]">
                  <img
                    src={previewData.blobUrl}
                    alt={displayName}
                    className="max-w-full max-h-[70vh] rounded-lg shadow-sm object-contain bg-white"
                  />
                </div>
              ) : previewData.isDocx && docxHtml ? (
                <div className="p-4 sm:p-6">
                  <div
                    className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 text-xs sm:text-[13px] text-slate-800 leading-relaxed max-w-none
                      [&_h1]:text-lg [&_h1]:font-extrabold [&_h1]:text-slate-900 [&_h1]:mb-3
                      [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-5 [&_h2]:mb-2
                      [&_h3]:text-sm [&_h3]:font-bold [&_h3]:text-slate-900 [&_h3]:mt-4 [&_h3]:mb-1.5
                      [&_p]:mb-2.5
                      [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2.5
                      [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2.5
                      [&_li]:mb-1
                      [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_table]:text-xs
                      [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-bold
                      [&_td]:border [&_td]:border-slate-300 [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-top"
                    dangerouslySetInnerHTML={{ __html: docxHtml }}
                  />
                </div>
              ) : previewData.isExcel && excelSheets.length > 0 ? (
                <div className="p-4 flex flex-col gap-3">
                  {excelSheets.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {excelSheets.map((s, idx) => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => setActiveSheetIdx(idx)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                            activeSheetIdx === idx
                              ? 'bg-[#0F5132] text-white'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div
                    className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 overflow-x-auto text-xs text-slate-800
                      [&_table]:w-full [&_table]:border-collapse
                      [&_td]:border [&_td]:border-slate-300 [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:whitespace-nowrap
                      [&_tr:first-child_td]:bg-slate-100 [&_tr:first-child_td]:font-bold"
                    dangerouslySetInnerHTML={{
                      __html: excelSheets[activeSheetIdx]?.html || '',
                    }}
                  />
                </div>
              ) : (
                <div className="p-8 text-center flex flex-col items-center justify-center gap-3 min-h-[420px]">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-[#0F5132] flex items-center justify-center text-2xl font-bold">
                    📄
                  </div>
                  <div className="text-sm font-bold text-slate-900 break-all max-w-md">{displayName}</div>
                  <p className="text-xs text-slate-600 leading-relaxed max-w-md">
                    Pratinjau langsung tidak tersedia untuk format file ini.
                    Silakan klik tombol di bawah untuk mengunduh dan membukanya di perangkat Anda.
                  </p>
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(previewData.blobUrl, displayName)}
                    className="mt-1 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] cursor-pointer"
                  >
                    ⬇ Unduh {displayName}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
