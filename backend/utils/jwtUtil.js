const crypto = require("crypto");

const DEFAULT_EXPIRES_IN_SEC = 24 * 60 * 60; // 24 jam

function getJwtSecret() {
    return (
        process.env.JWT_SECRET ||
        process.env.APP_SECRET ||
        `simkp-fti-unand-${process.env.DB_NAME || "default"}-hs256-secret`
    );
}

function base64UrlEncode(input) {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
    return buf.toString("base64url");
}

function base64UrlDecodeJson(segment) {
    try {
        const jsonStr = Buffer.from(segment, "base64url").toString("utf8");
        return JSON.parse(jsonStr);
    } catch {
        return null;
    }
}

function signJwt(payload = {}, expiresInSec = DEFAULT_EXPIRES_IN_SEC) {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: "HS256", typ: "JWT" };
    const fullPayload = {
        ...payload,
        iat: nowSec,
        exp: nowSec + expiresInSec,
    };

    const headerSeg = base64UrlEncode(JSON.stringify(header));
    const payloadSeg = base64UrlEncode(JSON.stringify(fullPayload));
    const signingInput = `${headerSeg}.${payloadSeg}`;
    const sig = crypto.createHmac("sha256", getJwtSecret()).update(signingInput).digest("base64url");
    return `${signingInput}.${sig}`;
}

function verifyJwt(token) {
    if (typeof token !== "string") {
        return { valid: false, error: "Token tidak valid." };
    }
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some((p) => !p)) {
        return { valid: false, error: "Format token JWT tidak valid." };
    }

    const [headerSeg, payloadSeg, sigSeg] = parts;
    const header = base64UrlDecodeJson(headerSeg);
    if (!header || header.alg !== "HS256" || header.typ !== "JWT") {
        return { valid: false, error: "Algoritma token JWT tidak diizinkan." };
    }

    const signingInput = `${headerSeg}.${payloadSeg}`;
    const expectedSig = crypto.createHmac("sha256", getJwtSecret()).update(signingInput).digest();
    let providedSig;
    try {
        providedSig = Buffer.from(sigSeg, "base64url");
    } catch {
        return { valid: false, error: "Signature token tidak valid." };
    }

    if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
        return { valid: false, error: "Verifikasi signature token JWT gagal." };
    }

    const payload = base64UrlDecodeJson(payloadSeg);
    if (!payload || typeof payload !== "object") {
        return { valid: false, error: "Payload token JWT tidak valid." };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
        return { valid: false, error: "Token JWT telah kedaluwarsa." };
    }

    return { valid: true, payload };
}

module.exports = {
    signJwt,
    verifyJwt,
};
