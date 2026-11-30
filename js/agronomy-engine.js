(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroEngine = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EARTH_RADIUS_M = 6378137;
    const DEG_TO_RAD = Math.PI / 180;

    const CROP_AGRONOMY_PROFILES = {
        'maiz': { kcInit: 0.35, kcMid: 1.20, kcEnd: 0.60, tBase: 10, cycleGdd: 1450, cycleDays: 115, yieldKgHa: 6500, priceUsdKg: 0.32, fertCostHa: 280 },
        'cafe': { kcInit: 0.90, kcMid: 1.10, kcEnd: 0.95, tBase: 12, cycleGdd: 2200, cycleDays: 240, yieldKgHa: 1800, priceUsdKg: 3.40, fertCostHa: 420 },
        'frijol': { kcInit: 0.40, kcMid: 1.15, kcEnd: 0.35, tBase: 10, cycleGdd: 1100, cycleDays: 85, yieldKgHa: 1900, priceUsdKg: 1.35, fertCostHa: 210 },
        'tomate': { kcInit: 0.60, kcMid: 1.15, kcEnd: 0.80, tBase: 10, cycleGdd: 1350, cycleDays: 95, yieldKgHa: 42000, priceUsdKg: 0.65, fertCostHa: 540 },
        'arroz': { kcInit: 1.05, kcMid: 1.20, kcEnd: 0.90, tBase: 10, cycleGdd: 1650, cycleDays: 125, yieldKgHa: 5800, priceUsdKg: 0.48, fertCostHa: 360 },
        'cacao': { kcInit: 1.00, kcMid: 1.05, kcEnd: 1.00, tBase: 13, cycleGdd: 2400, cycleDays: 210, yieldKgHa: 1200, priceUsdKg: 3.80, fertCostHa: 350 },
        'aguacate': { kcInit: 0.60, kcMid: 0.85, kcEnd: 0.75, tBase: 12, cycleGdd: 2300, cycleDays: 240, yieldKgHa: 9500, priceUsdKg: 1.80, fertCostHa: 480 },
        'papa': { kcInit: 0.50, kcMid: 1.15, kcEnd: 0.75, tBase: 7, cycleGdd: 1250, cycleDays: 105, yieldKgHa: 26000, priceUsdKg: 0.52, fertCostHa: 460 },
        'default': { kcInit: 0.45, kcMid: 1.10, kcEnd: 0.65, tBase: 10, cycleGdd: 1400, cycleDays: 110, yieldKgHa: 5000, priceUsdKg: 0.60, fertCostHa: 300 }
    };

    function normalizeCropKey(name) {
        const norm = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        for (const key of Object.keys(CROP_AGRONOMY_PROFILES)) {
            if (key !== 'default' && norm.includes(key)) return key;
        }
        return 'default';
    }

    function getCropParameters(cropName) {
        return CROP_AGRONOMY_PROFILES[normalizeCropKey(cropName)];
    }

    function haversineMeters(p1, p2) {
        const dLat = (p2.lat - p1.lat) * DEG_TO_RAD;
        const dLng = (p2.lng - p1.lng) * DEG_TO_RAD;
        const lat1 = p1.lat * DEG_TO_RAD;
        const lat2 = p2.lat * DEG_TO_RAD;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
        return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    /**
     * Calcula área geodésica esférica (hectáreas, acres, manzanas), perímetro y centroide de un polígono.
     */
    function computePolygonMetrics(points) {
        if (!Array.isArray(points) || points.length === 0) {
            return { areaM2: 0, areaHa: 1.0, areaAcres: 2.471, areaManzanas: 1.431, perimeterM: 400, centroid: null, isEstimated: true };
        }
        const valid = points.filter(p => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
            .map(p => ({ lat: Number(p.lat), lng: Number(p.lng) }));

        if (valid.length === 0) {
            return { areaM2: 0, areaHa: 1.0, areaAcres: 2.471, areaManzanas: 1.431, perimeterM: 400, centroid: null, isEstimated: true };
        }

        const avgLat = valid.reduce((s, p) => s + p.lat, 0) / valid.length;
        const avgLng = valid.reduce((s, p) => s + p.lng, 0) / valid.length;

        if (valid.length < 3) {
            return {
                areaM2: 10000,
                areaHa: 1.0,
                areaAcres: 2.471,
                areaManzanas: 1.431,
                perimeterM: 400,
                centroid: { lat: avgLat, lng: avgLng },
                isEstimated: true
            };
        }

        // Fórmula geodésica esférica para polígonos sobre WGS-84
        let total = 0;
        let perimeterM = 0;
        for (let i = 0; i < valid.length; i++) {
            const p1 = valid[i];
            const p2 = valid[(i + 1) % valid.length];
            total += ((p2.lng - p1.lng) * DEG_TO_RAD) * (2 + Math.sin(p1.lat * DEG_TO_RAD) + Math.sin(p2.lat * DEG_TO_RAD));
            perimeterM += haversineMeters(p1, p2);
        }

        const areaM2 = Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
        const areaHa = Math.max(0.01, areaM2 / 10000);
        return {
            areaM2: Number(areaM2.toFixed(2)),
            areaHa: Number(areaHa.toFixed(3)),
            areaAcres: Number((areaHa * 2.47105).toFixed(3)),
            areaManzanas: Number((areaHa * 1.4308).toFixed(3)),
            perimeterM: Number(perimeterM.toFixed(1)),
            centroid: { lat: Number(avgLat.toFixed(6)), lng: Number(avgLng.toFixed(6)) },
            isEstimated: false
        };
    }

    function getDayOfYear(dateInput) {
        const d = dateInput ? new Date(dateInput) : new Date();
        const start = new Date(d.getFullYear(), 0, 0);
        return Math.max(1, Math.min(366, Math.floor((d - start) / 86400000)));
    }

    /**
     * Evapotranspiración de referencia FAO-56 (Hargreaves-Samani calibrado con radiación extraterrestre Ra).
     */
    function computeET0Hargreaves(tMin, tMax, latDeg = 13.7, dayOfYear = getDayOfYear()) {
        const tMinN = Number(tMin);
        const tMaxN = Number(tMax);
        const tMean = (tMinN + tMaxN) / 2;
        const deltaT = Math.max(1, tMaxN - tMinN);

        const phi = latDeg * DEG_TO_RAD;
        const dr = 1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365);
        const delta = 0.409 * Math.sin((2 * Math.PI * dayOfYear) / 365 - 1.39);
        const arg = Math.max(-0.999, Math.min(0.999, -Math.tan(phi) * Math.tan(delta)));
        const ws = Math.acos(arg);
        const gsc = 0.0820; // MJ m-2 min-1
        const raMj = ((24 * 60) / Math.PI) * gsc * dr * (ws * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(ws));
        // Conversión MJ -> mm equivalente (0.408)
        const et0 = 0.0023 * (tMean + 17.8) * Math.sqrt(deltaT) * (raMj * 0.408);
        return Number(Math.max(0.8, et0).toFixed(2));
    }

    function computeGrowthStage(daysElapsed, profile) {
        const ratio = Math.max(0, Math.min(1.2, daysElapsed / (profile.cycleDays || 110)));
        if (ratio < 0.15) return { stage: 'Emergencia / Establecimiento', kc: profile.kcInit, progressPct: Math.round(ratio * 100) };
        if (ratio < 0.45) return { stage: 'Desarrollo Vegetativo', kc: Number(((profile.kcInit + profile.kcMid) / 2).toFixed(2)), progressPct: Math.round(ratio * 100) };
        if (ratio < 0.78) return { stage: 'Floración y Llenado (Crítico)', kc: profile.kcMid, progressPct: Math.round(ratio * 100) };
        if (ratio < 1.0) return { stage: 'Maduración Fisiológica', kc: profile.kcEnd, progressPct: Math.round(ratio * 100) };
        return { stage: 'Listo para Cosecha', kc: profile.kcEnd, progressPct: 100 };
    }

    /**
     * Reporte agronómico determinista completo (sin Math.random).
     */
    function computeCropAgronomyReport({ crop, weatherDaily, referenceDate = new Date() }) {
        const profile = getCropParameters(crop?.name);
        let polygonPts = [];
        try {
            if (crop?.polygon_area) {
                polygonPts = typeof crop.polygon_area === 'string' ? JSON.parse(crop.polygon_area) : crop.polygon_area;
            }
        } catch (e) {}
        if ((!polygonPts || polygonPts.length === 0) && crop?.latitude && crop?.longitude) {
            polygonPts = [{ lat: Number(crop.latitude), lng: Number(crop.longitude) }];
        }

        const metrics = computePolygonMetrics(polygonPts);
        const lat = metrics.centroid ? metrics.centroid.lat : (Number(crop?.latitude) || 13.6929);

        const sowing = crop?.sowing_date ? new Date(crop.sowing_date) : new Date(referenceDate.getTime() - 25 * 86400000);
        const daysElapsed = Math.max(0, Math.floor((referenceDate - sowing) / 86400000));
        const stageInfo = computeGrowthStage(daysElapsed, profile);

        const maxArr = weatherDaily?.temperature_2m_max || [30, 31, 30, 29, 30, 31, 30];
        const minArr = weatherDaily?.temperature_2m_min || [20, 21, 20, 19, 20, 21, 20];
        const precipArr = weatherDaily?.precipitation_sum || weatherDaily?.precipitation_probability_max?.map(p => (p > 50 ? 6 : 0)) || [0, 0, 2, 0, 0, 1, 0];

        const dailySeries = maxArr.slice(0, 7).map((tMax, i) => {
            const tMin = minArr[i] ?? (tMax - 9);
            const et0 = computeET0Hargreaves(tMin, tMax, lat, getDayOfYear(referenceDate) + i);
            const etc = Number((et0 * stageInfo.kc).toFixed(2));
            const rainMm = Number(precipArr[i] || 0);
            const netIrrigationMm = Number(Math.max(0, etc - rainMm * 0.8).toFixed(2));
            const gddDay = Number(Math.max(0, ((tMax + tMin) / 2) - profile.tBase).toFixed(1));
            const thermalStress = tMax > 33 ? (tMax - 33) * 0.04 : (tMin < 10 ? (10 - tMin) * 0.04 : 0);
            const yieldFactor = Number(Math.max(0.65, Math.min(1.18, 1.08 - thermalStress - Math.max(0, netIrrigationMm - 6) * 0.015)).toFixed(3));
            return { et0, etc, netIrrigationMm, gddDay, yieldFactor };
        });

        const today = dailySeries[0];
        const dailyLiters = Math.round(today.netIrrigationMm * metrics.areaHa * 10000);
        const avgYieldFactor = dailySeries.reduce((s, d) => s + d.yieldFactor, 0) / dailySeries.length;
        const projectedYieldIndex = Math.round(avgYieldFactor * 100);
        const estimatedTotalKg = Math.round(profile.yieldKgHa * metrics.areaHa * avgYieldFactor);
        const daysRemaining = Math.max(0, profile.cycleDays - daysElapsed);
        const accumulatedGdd = Math.round(daysElapsed * (dailySeries[0].gddDay || 12));

        return {
            metrics,
            profile,
            daysElapsed,
            daysRemaining,
            accumulatedGdd,
            stage: stageInfo.stage,
            progressPct: stageInfo.progressPct,
            kc: stageInfo.kc,
            et0Today: today.et0,
            etcToday: today.etc,
            netIrrigationMmToday: today.netIrrigationMm,
            dailyLitersToday: dailyLiters,
            projectedYieldIndex,
            estimatedTotalKg,
            dailySeries
        };
    }

    return {
        computePolygonMetrics,
        computeET0Hargreaves,
        getCropParameters,
        computeGrowthStage,
        computeCropAgronomyReport
    };
}));
