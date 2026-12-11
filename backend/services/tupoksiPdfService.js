const PDFDocument = require("pdfkit");

const BULAN_ID = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function formatTanggalWibIndonesia(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    })
        .format(date)
        .split("-");
    const [y, m, d] = parts;
    return `${Number(d)} ${BULAN_ID[Number(m) - 1] || m} ${y}`;
}

/**
 * FR-03 (Tahap 7D): Generator PDF Monokrom Resmi FTI Universitas Andalas untuk Dokumen Tupoksi
 */
function streamTupoksiPdf(res, { positions = [], signerName = "Eka Arianti, S.Kom., M.M.", signerNip = "198002282002122001", filename = "Tupoksi_FTI_Unand.pdf" }) {
    const doc = new PDFDocument({
        size: "A4",
        margins: { top: 48, bottom: 54, left: 56, right: 56 },
        info: {
            Title: "Uraian Tugas Pokok dan Fungsi (Tupoksi) — FTI Universitas Andalas",
            Author: "Fakultas Teknologi Informasi, Universitas Andalas",
        },
    });

    const safeFilename = String(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
    doc.pipe(res);

    const pageWidth = doc.page.width;
    const left = doc.page.margins.left;
    const right = pageWidth - doc.page.margins.right;
    const contentWidth = right - left;
    const tanggalCetak = formatTanggalWibIndonesia(new Date());

    // Kop Surat Resmi Monokrom FTI Universitas Andalas
    doc.fillColor("#000000");
    doc.font("Helvetica-Bold").fontSize(10.5).text("KEMENTERIAN PENDIDIKAN TINGGI, SAINS, DAN TEKNOLOGI", left, 42, {
        width: contentWidth,
        align: "center",
    });
    doc.font("Helvetica-Bold").fontSize(12).text("UNIVERSITAS ANDALAS", {
        width: contentWidth,
        align: "center",
    });
    doc.font("Helvetica-Bold").fontSize(13).text("FAKULTAS TEKNOLOGI INFORMASI", {
        width: contentWidth,
        align: "center",
    });
    doc.font("Helvetica").fontSize(8.5).text("Kampus Limau Manis, Padang 25163 · Sumatera Barat · Website: https://fti.unand.ac.id", {
        width: contentWidth,
        align: "center",
    });

    // Garis pemisah ganda hitam-putih
    const lineY = doc.y + 8;
    doc.lineWidth(1.8).moveTo(left, lineY).lineTo(right, lineY).stroke("#000000");
    doc.lineWidth(0.6).moveTo(left, lineY + 3).lineTo(right, lineY + 3).stroke("#000000");

    // Judul Dokumen
    doc.y = lineY + 18;
    doc.font("Helvetica-Bold").fontSize(12).text("URAIAN TUGAS POKOK DAN FUNGSI (TUPOKSI)", left, doc.y, {
        width: contentWidth,
        align: "center",
    });
    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(9.5).text(`Tanggal Cetak: ${tanggalCetak} (WIB)`, {
        width: contentWidth,
        align: "center",
    });
    doc.moveDown(1);

    if (!positions.length) {
        doc.font("Helvetica-Oblique").fontSize(10).text("Tidak ada data jabatan atau tupoksi aktif yang tersedia.", left, doc.y);
    } else {
        positions.forEach((pos, pIdx) => {
            if (pIdx > 0 && doc.y > doc.page.height - 170) {
                doc.addPage();
            }

            // Header Jabatan (monokrom tegas)
            const boxY = doc.y;
            doc.lineWidth(0.75).rect(left, boxY, contentWidth, 22).stroke("#000000");
            doc.font("Helvetica-Bold").fontSize(10).text(
                `${pIdx + 1}. Jabatan: ${pos.nama_jabatan}${pos.unit_label ? `  |  Unit: ${pos.unit_label}` : ""}`,
                left + 8,
                boxY + 6,
                { width: contentWidth - 16 }
            );
            doc.y = boxY + 28;

            const items = Array.isArray(pos.tupoksi) ? pos.tupoksi : [];
            if (items.length === 0) {
                doc.font("Helvetica-Oblique").fontSize(9.5).text("Belum ada butir tupoksi aktif tercatat pada jabatan ini.", left + 12, doc.y, {
                    width: contentWidth - 12,
                });
                doc.moveDown(0.8);
            } else {
                items.forEach((t, idx) => {
                    if (doc.y > doc.page.height - 95) {
                        doc.addPage();
                    }
                    const yStart = doc.y;
                    doc.font("Helvetica-Bold").fontSize(9.5).text(`${idx + 1}.`, left + 10, yStart, { width: 22 });
                    doc.font("Helvetica").fontSize(9.5).text(String(t.uraian_tupoksi || "-"), left + 32, yStart, {
                        width: contentWidth - 36,
                        align: "justify",
                    });
                    doc.moveDown(0.35);
                });
                doc.moveDown(0.6);
            }
        });
    }

    // Blok Pengesahan (kanan bawah)
    if (doc.y > doc.page.height - 150) {
        doc.addPage();
    }
    doc.moveDown(1.2);
    const sigX = left + contentWidth * 0.54;
    const sigW = contentWidth * 0.46;
    doc.font("Helvetica").fontSize(9.5).text(`Padang, ${tanggalCetak}`, sigX, doc.y, { width: sigW });
    doc.font("Helvetica-Bold").fontSize(9.5).text("Kepala Kantor Sekretariat FTI,", sigX, doc.y + 2, { width: sigW });
    doc.moveDown(3.2);
    doc.font("Helvetica-Bold").fontSize(10).text(signerName, sigX, doc.y, { width: sigW, underline: true });
    doc.font("Helvetica").fontSize(9).text(`NIP. ${signerNip}`, sigX, doc.y + 2, { width: sigW });

    doc.end();
}

module.exports = {
    streamTupoksiPdf,
    formatTanggalWibIndonesia,
};
