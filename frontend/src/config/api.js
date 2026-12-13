const fallback = import.meta.env.PROD ? window.location.origin : "http://localhost:5000";
export const API_URL = (import.meta.env.VITE_API_URL || fallback).replace(/\/$/, "");
export const API_BASE_URL = API_URL.endsWith("/api") ? API_URL : `${API_URL}/api`;
