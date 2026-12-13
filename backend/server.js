
const express = require("express");
const cors = require("cors");
const compression = require("compression");
const path = require("path");
const db = require("./config/database");
const authRoutes = require("./routes/authRoutes");
const managementRoutes = require("./routes/managementRoutes");
const penugasanRoutes = require("./routes/penugasanRoutes");
const logbookRoutes = require("./routes/logbookRoutes");
const kepanitiaanRoutes = require("./routes/kepanitiaanRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const rekapRoutes = require("./routes/rekapRoutes");
const rekomendasiRoutes = require("./routes/rekomendasiRoutes");
const disiplinRoutes = require("./routes/disiplinRoutes");
const catatanDisiplinRoutes = require("./routes/catatanDisiplinRoutes");
const laporanRoutes = require("./routes/laporanRoutes");
const auditRoutes = require("./routes/auditRoutes");
const hierarchyRoutes = require("./routes/hierarchyRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(compression());
app.use(cors());
app.use(express.json({ limit: "15mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use("/api/auth", authRoutes);
app.use("/api/management", managementRoutes);
app.use("/api", penugasanRoutes);
app.use("/api", logbookRoutes);
app.use("/api", kepanitiaanRoutes);
app.use("/api", dashboardRoutes);
app.use("/api", rekapRoutes);
app.use("/api", rekomendasiRoutes);
app.use("/api", disiplinRoutes);
app.use("/api", catatanDisiplinRoutes);
app.use("/api", laporanRoutes);
app.use("/api", auditRoutes);
app.use("/api", hierarchyRoutes);
app.use("/", penugasanRoutes);

const frontendDist = path.join(__dirname, "public");
app.use(express.static(frontendDist));
app.get(/^\/(?!api|uploads).*/, (req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
});

async function startServer() {
    try {
        await db.initializeDatabase();
        app.listen(PORT, () => {
            console.log(`Server berjalan di http://localhost:${PORT}`);
            console.log("Database MySQL dan tabel berhasil disiapkan.");
        });
    } catch (error) {
        console.error("Backend gagal dijalankan:", error.message);
        process.exitCode = 1;
    }
}

startServer();
