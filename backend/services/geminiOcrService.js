const { GoogleGenAI, Type } = require("@google/genai");

function createGeminiClient(apiKey) {
    const trimmed = String(apiKey || "").trim();
    if (trimmed.startsWith("AQ.")) {
        return new GoogleGenAI({ vertexai: true, apiKey: trimmed });
    }
    return new GoogleGenAI({ apiKey: trimmed });
}

const ACADEMIC_TITLE_PATTERNS = [
    /\bprof\.?\b/gi,
    /\bdr\.?\b/gi,
    /\bdrs\.?\b/gi,
    /\bdra\.?\b/gi,
    /\bir\.?\b/gi,
    /\beng\.?\b/gi,
    /\bh\.?\b/gi,
    /\bhj\.?\b/gi,
    /\bs\.?\s*t\.?\b/gi,
    /\bs\.?\s*kom\.?\b/gi,
    /\bs\.?\s*si\.?\b/gi,
    /\bs\.?\s*e\.?\b/gi,
    /\bs\.?\s*pd\.?\b/gi,
    /\bs\.?\s*h\.?\b/gi,
    /\bs\.?\s*sos\.?\b/gi,
    /\bm\.?\s*t\.?\b/gi,
    /\bm\.?\s*kom\.?\b/gi,
    /\bm\.?\s*eng\.?\b/gi,
    /\bm\.?\s*sc\.?\b/gi,
    /\bm\.?\s*si\.?\b/gi,
    /\bm\.?\s*m\.?\b/gi,
    /\bm\.?\s*cs\.?\b/gi,
    /\bm\.?\s*ti\.?\b/gi,
    /\bm\.?\s*pd\.?\b/gi,
    /\bph\.?\s*d\.?\b/gi,
    /\ba\.?\s*md\.?\s*t\.?\b/gi,
    /\ba\.?\s*md\.?\b/gi,
    /\bs\.?\s*tr\.?\s*kom\.?\b/gi,
    /\bm\.?\s*tr\.?\s*kom\.?\b/gi,
    /\bi\.?\s*p\.?\s*m\.?\b/gi,
    /\bi\.?\s*p\.?\s*u\.?\b/gi,
];

function stripAcademicTitles(rawName) {
    let text = String(rawName || "").trim();
    if (!text) return "";
    // Pisahkan gelar setelah koma terlebih dahulu jika ada
    const beforeComma = text.split(",")[0];
    let cleaned = beforeComma;
    for (const pat of ACADEMIC_TITLE_PATTERNS) {
        cleaned = cleaned.replace(pat, " ");
    }
    return cleaned
        .replace(/[^a-zA-Z\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function normalizeJabatanKepanitiaan(rawRole) {
    const r = String(rawRole || "").toLowerCase().trim();
    if (r.includes("wakil ketua") || r.includes("wakil")) return "Wakil Ketua";
    if (r.includes("ketua")) return "Ketua";
    if (r.includes("sekretaris")) return "Sekretaris";
    if (r.includes("bendahara")) return "Bendahara";
    return "Anggota";
}

function matchMembersToCandidates(extractedMembers = [], candidates = []) {
    const normalizedCandidates = candidates.map((c) => {
        const clean = stripAcademicTitles(c.nama);
        const tokens = clean.split(" ").filter((t) => t.length >= 2);
        return { ...c, clean, tokens };
    });

    return (Array.isArray(extractedMembers) ? extractedMembers : []).map((member, index) => {
        const namaDiSk = String(member?.nama_di_sk || member?.nama_tanpa_gelar || "").trim();
        const rawNoTitle = String(member?.nama_tanpa_gelar || namaDiSk).trim();
        const cleanTarget = stripAcademicTitles(rawNoTitle) || stripAcademicTitles(namaDiSk);
        const targetTokens = cleanTarget.split(" ").filter((t) => t.length >= 2);

        let bestMatch = null;
        let bestScore = 0;

        if (cleanTarget) {
            for (const cand of normalizedCandidates) {
                if (!cand.clean) continue;
                // 1. Kecocokan persis setelah strip gelar
                if (cand.clean === cleanTarget) {
                    bestMatch = cand;
                    bestScore = 1.0;
                    break;
                }
                // 2. Substring langsung (minimal 4 karakter)
                if (
                    cleanTarget.length >= 4 &&
                    (cand.clean.includes(cleanTarget) || cleanTarget.includes(cand.clean))
                ) {
                    const score = 0.9;
                    if (score > bestScore) {
                        bestScore = score;
                        bestMatch = cand;
                    }
                    continue;
                }
                // 3. Token overlap
                if (targetTokens.length > 0 && cand.tokens.length > 0) {
                    const matchedTokens = targetTokens.filter((tok) => cand.tokens.includes(tok));
                    const ratio = matchedTokens.length / Math.min(targetTokens.length, cand.tokens.length);
                    if (ratio >= 0.75 && matchedTokens.length >= Math.min(2, targetTokens.length)) {
                        const score = ratio * 0.85;
                        if (score > bestScore) {
                            bestScore = score;
                            bestMatch = cand;
                        }
                    }
                }
            }
        }

        return {
            index,
            nama_di_sk: namaDiSk,
            nama_tanpa_gelar: rawNoTitle,
            jabatan_kepanitiaan: normalizeJabatanKepanitiaan(member?.jabatan_kepanitiaan),
            jabatan_asli_sk: String(member?.jabatan_kepanitiaan || "Anggota").trim(),
            matched: Boolean(bestMatch),
            matched_user_id: bestMatch ? Number(bestMatch.id) : null,
            matched_user_nama: bestMatch ? bestMatch.nama : null,
            matched_user_jabatan: bestMatch ? bestMatch.jabatan : null,
        };
    });
}

const OCR_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
        jenis_dokumen: {
            type: Type.STRING,
            description: "Jenis dokumen resmi: 'SK' (Surat Keputusan), 'Surat Tugas', atau 'Lainnya'.",
        },
        nama_kepanitiaan: {
            type: Type.STRING,
            description: "Nama lengkap kegiatan/kepanitiaan pada SK, Surat Tugas, atau surat penunjukan.",
        },
        nomor_dokumen: {
            type: Type.STRING,
            description: "Nomor dokumen resmi (Nomor SK / Nomor Surat Tugas), misalnya 123/UN16.15.D/KPT/2026.",
        },
        nomor_sk: {
            type: Type.STRING,
            description: "Alias nomor dokumen resmi (samakan dengan nomor_dokumen).",
        },
        konsideran: {
            type: Type.STRING,
            description: "Ringkasan dasar pertimbangan / bagian 'Menimbang' / rujukan kegiatan bila tercantum, atau string kosong.",
        },
        tanggal_mulai: {
            type: Type.STRING,
            description: "Tanggal mulai periode kepanitiaan format YYYY-MM-DD, atau string kosong jika tidak tercantum.",
        },
        tanggal_selesai: {
            type: Type.STRING,
            description: "Tanggal selesai periode kepanitiaan format YYYY-MM-DD, atau string kosong jika tidak tercantum.",
        },
        anggota: {
            type: Type.ARRAY,
            description: "Daftar susunan anggota/personel kepanitiaan yang tercantum dalam SK, Surat Tugas, atau lampiran.",
            items: {
                type: Type.OBJECT,
                properties: {
                    nama_di_sk: {
                        type: Type.STRING,
                        description: "Nama lengkap persis seperti tertulis di dokumen (termasuk gelar jika ada).",
                    },
                    nama_tanpa_gelar: {
                        type: Type.STRING,
                        description: "Nama orang tanpa gelar akademik (misal Dr., Prof., S.Kom., M.T., A.Md.).",
                    },
                    jabatan_kepanitiaan: {
                        type: Type.STRING,
                        description: "Jabatan dalam kepanitiaan: Ketua, Wakil Ketua, Sekretaris, Bendahara, atau Anggota.",
                    },
                },
                required: ["nama_di_sk", "nama_tanpa_gelar", "jabatan_kepanitiaan"],
            },
        },
    },
    required: ["jenis_dokumen", "nama_kepanitiaan", "nomor_dokumen", "anggota"],
};

async function extractSkWithGemini(fileBuffer, mimeType) {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
        const err = new Error(
            "GEMINI_API_KEY belum dikonfigurasi pada server. Silakan isi form secara manual sambil melihat preview dokumen."
        );
        err.code = "OCR_API_KEY_MISSING";
        throw err;
    }

    const ai = createGeminiClient(apiKey);
    const prompt = `Anda adalah asisten OCR dokumen resmi kepanitiaan/penugasan di Fakultas Teknologi Informasi (FTI), Universitas Andalas.
Dokumen yang dilampirkan dapat berupa Surat Keputusan (SK), Surat Tugas, Nota Dinas, atau surat penunjukan panitia lainnya (dengan frasa seperti "Menugaskan kepada:", "Menimbang:", daftar tabel lampiran, atau daftar bernomor di badan surat).
Ekstrak informasi berikut secara akurat:
1. jenis_dokumen: Tentukan apakah dokumen ini "SK", "Surat Tugas", atau "Lainnya".
2. nama_kepanitiaan: Judul/nama kepanitiaan atau kegiatan.
3. nomor_dokumen & nomor_sk: Nomor resmi surat yang tertera di bagian atas dokumen.
4. konsideran: Ringkasan poin "Menimbang" / dasar pertimbangan / rujukan surat bila tercantum (kosongkan "" jika tidak ada).
5. tanggal_mulai dan tanggal_selesai: Periode kegiatan dalam format YYYY-MM-DD (kosongkan "" jika tidak tercantum jelas).
6. anggota: Seluruh daftar pengurus dan anggota panitia (termasuk Ketua, Wakil Ketua, Sekretaris, Bendahara, Koordinator, dan Anggota). Untuk setiap orang, tulis nama_di_sk (persis seperti di dokumen), nama_tanpa_gelar (hanya nama inti tanpa gelar akademik/profesi), dan jabatan_kepanitiaan.
Kembalikan hasil hanya dalam format JSON sesuai skema.`;

    const modelCandidates = Array.from(
        new Set(
            [
                (process.env.GEMINI_OCR_MODEL || "").trim(),
                "gemini-3.5-flash-lite",
                "gemini-3.8-flash",
                "gemini-2.5-flash",
            ].filter(Boolean)
        )
    );

    const safeMime =
        mimeType === "image/jpg"
            ? "image/jpeg"
            : mimeType && mimeType !== "application/octet-stream"
              ? mimeType
              : "application/pdf";
    const base64Data = fileBuffer.toString("base64");

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const parseJsonSafe = (raw) => {
        const cleaned = String(raw || "")
            .trim()
            .replace(/^```(?:json)?\s*/i, "")
            .replace(/\s*```$/i, "")
            .trim();
        return JSON.parse(cleaned);
    };

    let parsed = null;
    let lastError = null;

    outer: for (const modelName of modelCandidates) {
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
                const response = await ai.models.generateContent({
                    model: modelName,
                    contents: [
                        {
                            role: "user",
                            parts: [
                                { text: prompt },
                                {
                                    inlineData: {
                                        mimeType: safeMime,
                                        data: base64Data,
                                    },
                                },
                            ],
                        },
                    ],
                    config: {
                        responseMimeType: "application/json",
                        responseSchema: OCR_RESPONSE_SCHEMA,
                        temperature: 0.1,
                    },
                });
                const rawText = typeof response?.text === "function" ? response.text() : response?.text;
                if (!rawText) {
                    throw new Error("Respons kosong dari Gemini API.");
                }
                parsed = parseJsonSafe(rawText);
                lastError = null;
                break outer;
            } catch (err) {
                lastError = err;
                const msg = String(err?.message || "");
                const isFatalAuth =
                    msg.includes("API_KEY_INVALID") ||
                    msg.includes("401") ||
                    msg.includes("403") ||
                    msg.includes("PERMISSION_DENIED");
                if (isFatalAuth) {
                    throw err;
                }
                const isModelMissing =
                    msg.includes("404") ||
                    msg.includes("NOT_FOUND") ||
                    msg.includes("INVALID_ARGUMENT") ||
                    msg.includes("400");
                if (isModelMissing) {
                    // Langsung pindah ke model cadangan
                    break;
                }
                // Transient error (cold-start, 503, 500, 429, network, JSON glitch): retry 1x sebelum pindah model
                if (attempt < 2) {
                    await sleep(900);
                }
            }
        }
    }
    if (lastError || !parsed) {
        throw lastError || new Error("Respons kosong dari Gemini API.");
    }
    const normalizeDate = (val) => {
        const s = String(val || "").trim();
        return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
    };

    const rawJenis = String(parsed.jenis_dokumen || "").trim();
    const jenisDokumen = ["SK", "Surat Tugas", "Lainnya"].includes(rawJenis)
        ? rawJenis
        : /surat\s+tugas/i.test(rawJenis)
          ? "Surat Tugas"
          : /sk|keputusan/i.test(rawJenis)
            ? "SK"
            : "SK";
    const nomorDokumen = String(parsed.nomor_dokumen || parsed.nomor_sk || "").trim();

    return {
        jenis_dokumen: jenisDokumen,
        nama_kepanitiaan: String(parsed.nama_kepanitiaan || "").trim(),
        nomor_dokumen: nomorDokumen,
        nomor_sk: nomorDokumen,
        konsideran: String(parsed.konsideran || "").trim(),
        tanggal_mulai: normalizeDate(parsed.tanggal_mulai),
        tanggal_selesai: normalizeDate(parsed.tanggal_selesai),
        anggota: Array.isArray(parsed.anggota) ? parsed.anggota : [],
    };
}

/**
 * Mengekstrak daftar butir Uraian Tugas Pokok dan Fungsi (Tupoksi) dari dokumen PDF / gambar (JPG/PNG)
 * menggunakan Gemini API (multimodal structured JSON output).
 */
async function extractTupoksiWithGemini(fileBuffer, mimeType, targetJabatanName = "") {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !apiKey.trim()) {
        throw new Error("GEMINI_API_KEY belum dikonfigurasi pada server backend (.env).");
    }

    const ai = createGeminiClient(apiKey);
    const base64Data = fileBuffer.toString("base64");
    const safeMime = mimeType === "image/jpg" ? "image/jpeg" : (mimeType || "application/pdf");

    const focusInstruction = targetJabatanName
        ? `Jika dokumen memuat tupoksi untuk beberapa jabatan, utamakan mengekstrak butir tugas/fungsi untuk jabatan "${targetJabatanName}". Jika dokumen hanya memuat satu daftar tugas/fungsi umum, ekstrak seluruh butir tugas yang ada.`
        : "Ekstrak seluruh butir uraian tugas pokok dan fungsi (tupoksi) yang tercantum dalam dokumen.";

    const prompt = `Anda adalah asisten administrasi kepegawaian Fakultas Teknologi Informasi (FTI) Universitas Andalas.
Baca dokumen terlampir (PDF / foto dokumen SK / OTK / Uraian Tugas) secara teliti dan ekstrak seluruh butir Uraian Tugas Pokok dan Fungsi (Tupoksi).
Aturan:
1. ${focusInstruction}
2. Setiap elemen dalam array "items" berisi 1 kalimat/butir uraian tugas yang utuh dan jelas dalam Bahasa Indonesia.
3. Hapus awalan penomoran seperti "1.", "2.", "a.", "b.", "-", atau "•" di awal setiap butir.
4. Jangan masukkan kop surat, nomor SK, tanda tangan, atau judul bab sebagai butir tupoksi.
5. Kembalikan HANYA JSON valid sesuai skema.`;

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            items: {
                type: Type.ARRAY,
                items: {
                    type: Type.STRING,
                },
            },
        },
        required: ["items"],
    };

    const candidateModels = [
        (process.env.GEMINI_OCR_MODEL || process.env.GEMINI_MODEL || "").trim(),
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let response = null;
    let lastError = null;
    for (const modelName of candidateModels) {
        try {
            response = await ai.models.generateContent({
                model: modelName,
                contents: [
                    {
                        role: "user",
                        parts: [
                            { text: prompt },
                            {
                                inlineData: {
                                    mimeType: safeMime,
                                    data: base64Data,
                                },
                            },
                        ],
                    },
                ],
                config: {
                    responseMimeType: "application/json",
                    responseSchema,
                    temperature: 0.1,
                },
            });
            lastError = null;
            break;
        } catch (err) {
            lastError = err;
            const msg = String(err?.message || "");
            const isModelIssue =
                msg.includes("404") ||
                msg.includes("not found") ||
                msg.includes("NOT_FOUND") ||
                msg.includes("INVALID_ARGUMENT") ||
                msg.includes("400");
            if (!isModelIssue) throw err;
        }
    }
    if (lastError) throw lastError;

    const rawText = typeof response?.text === "function" ? response.text() : response?.text;
    if (!rawText) {
        throw new Error("Respons kosong dari layanan pembacaan dokumen.");
    }

    const parsed = JSON.parse(rawText);
    const cleaned = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((s) => String(s || "").replace(/^\s*(?:\d+[.)]|[a-zA-Z][.)]|[-•*])\s*/, "").trim())
        .filter((s) => s.length >= 3);

    // Deduplikasi case-insensitive sambil mempertahankan urutan asli
    const seen = new Set();
    const uniqueItems = [];
    for (const item of cleaned) {
        const key = item.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            uniqueItems.push(item);
        }
    }

    return uniqueItems;
}

module.exports = {
    stripAcademicTitles,
    normalizeJabatanKepanitiaan,
    matchMembersToCandidates,
    extractSkWithGemini,
    extractTupoksiWithGemini,
};
