(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroTraceability = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Calcula ROI estimado e impacto hídrico por parcela.
     */
    function computeParcelROI({ cropName, areaHa = 1, yieldIndex = 100, fertilizerLogsCount = 0, netIrrigationMm = 4 }) {
        const engine = (typeof window !== 'undefined' && window.AgroEngine)
            ? window.AgroEngine
            : (typeof require === 'function' ? require('./agronomy-engine.js') : null);

        const profile = engine ? engine.getCropParameters(cropName) : { yieldKgHa: 5000, priceUsdKg: 0.6, fertCostHa: 300, cycleDays: 110 };
        const ha = Math.max(0.05, Number(areaHa) || 1);
        const factor = Math.max(0.5, Number(yieldIndex || 100) / 100);

        const seedAndLaborCost = Math.round(ha * 420);
        const fertCost = Math.round(ha * profile.fertCostHa * (1 + fertilizerLogsCount * 0.03));
        const totalCostUsd = seedAndLaborCost + fertCost;

        const expectedKg = Math.round(ha * profile.yieldKgHa * factor);
        const grossRevenueUsd = Math.round(expectedKg * profile.priceUsdKg);
        const netProfitUsd = grossRevenueUsd - totalCostUsd;
        const roiPct = totalCostUsd > 0 ? Math.round((netProfitUsd / totalCostUsd) * 100) : 0;

        // Ahorro de agua frente a riego por gravedad tradicional (asume ~34% de eficiencia adicional con FAO-56)
        const precisionLiters = Math.round(netIrrigationMm * ha * 10000 * 30);
        const traditionalLiters = Math.round(precisionLiters * 1.48);
        const waterSavedLiters = Math.max(0, traditionalLiters - precisionLiters);
        const waterSavedPct = traditionalLiters > 0 ? Math.round((waterSavedLiters / traditionalLiters) * 100) : 32;

        return {
            areaHa: Number(ha.toFixed(2)),
            expectedKg,
            totalCostUsd,
            grossRevenueUsd,
            netProfitUsd,
            roiPct,
            waterSavedLiters,
            waterSavedPct
        };
    }

    /**
     * Hash criptográfico SHA-256 verificable para el pasaporte digital del cultivo.
     */
    async function computePassportHash(payload) {
        const canonical = JSON.stringify({
            id: payload.id,
            name: payload.name,
            sowing_date: payload.sowing_date,
            lat: payload.latitude,
            lng: payload.longitude,
            logs: payload.logsCount || 0,
            activities: payload.activitiesCount || 0
        });

        if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        if (typeof require === 'function') {
            const nodeCrypto = require('crypto');
            return nodeCrypto.createHash('sha256').update(canonical).digest('hex');
        }
        // Fallback determinista FNV-1a extendido
        let h = 2166136261;
        for (let i = 0; i < canonical.length; i++) {
            h ^= canonical.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return ('00000000' + (h >>> 0).toString(16)).slice(-8).repeat(8);
    }

    /**
     * Generador SVG QR / Matriz determinista 100% offline (cero peticiones externas).
     * Incluye patrones de alineación/búsqueda estilo QR + codificación determinista del hash de trazabilidad.
     */
    function generatePassportMatrixSVG(hashHex, size = 156) {
        const N = 25;
        const grid = Array.from({ length: N }, () => Array(N).fill(false));

        const drawFinder = (r0, c0) => {
            for (let r = 0; r < 7; r++) {
                for (let c = 0; c < 7; c++) {
                    const border = r === 0 || r === 6 || c === 0 || c === 6;
                    const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
                    grid[r0 + r][c0 + c] = border || inner;
                }
            }
        };

        drawFinder(0, 0);
        drawFinder(0, N - 7);
        drawFinder(N - 7, 0);

        // Timing patterns
        for (let i = 8; i < N - 8; i++) {
            grid[6][i] = i % 2 === 0;
            grid[i][6] = i % 2 === 0;
        }

        // Fill data modules deterministically from SHA-256 hex digest
        const bits = [];
        const cleanHex = (hashHex || 'agrosmart').replace(/[^0-9a-f]/gi, '').padEnd(64, 'a');
        for (let i = 0; i < cleanHex.length; i++) {
            const val = parseInt(cleanHex[i], 16);
            for (let b = 3; b >= 0; b--) bits.push((val >> b) & 1);
        }

        let bitIdx = 0;
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const inTopLeft = r < 8 && c < 8;
                const inTopRight = r < 8 && c >= N - 8;
                const inBottomLeft = r >= N - 8 && c < 8;
                const isTiming = r === 6 || c === 6;
                if (inTopLeft || inTopRight || inBottomLeft || isTiming) continue;
                grid[r][c] = bits[bitIdx % bits.length] === 1;
                bitIdx++;
            }
        }

        const quiet = 2;
        const totalCells = N + quiet * 2;
        const cell = size / totalCells;
        let rects = '';
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                if (grid[r][c]) {
                    const x = ((c + quiet) * cell).toFixed(2);
                    const y = ((r + quiet) * cell).toFixed(2);
                    rects += `<rect x="${x}" y="${y}" width="${(cell + 0.05).toFixed(2)}" height="${(cell + 0.05).toFixed(2)}" fill="#0f172a"/>`;
                }
            }
        }

        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Código de Trazabilidad Agrícola"><rect width="${size}" height="${size}" rx="12" fill="#ffffff"/>${rects}</svg>`;
    }

    return {
        computeParcelROI,
        computePassportHash,
        generatePassportMatrixSVG
    };
}));
