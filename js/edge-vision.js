/**
 * AgroSmart Edge Vision (Visión Espectral Local v3 - 100% Offline)
 *
 * Segmentación foliar multiespectral sobre HTML5 Canvas sin internet:
 *  - Índices ExG (Excess Green), NGRDI, CIVE-aproximado, saturación y brillo adaptativo.
 *  - Relleno BFS desde el perímetro exterior (Outer-Background Flood Fill) para separar
 *    espacios abiertos entre hojas/tallos de perforaciones interiores reales (hoyos).
 *  - Clasificación multietapa (Óptimo, Bueno, Estrés Leve, Malo, Crítico) contrastada
 *    contra memoria espectral de referencia en el navegador.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.AgroEdgeVision = api;
    }
}(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    const PLANT_PROTOTYPE_MEMORY = [
        {
            id: 'proto_excellent_vigor',
            label: 'Hoja Sana Vigorosa (Óptimo)',
            tier: 'excelente',
            healthyPct: 90,
            chlorosisPct: 3,
            necrosisPct: 1,
            mildewPct: 2,
            holePct: 0,
            avgExg: 56
        },
        {
            id: 'proto_good_healthy',
            label: 'Follaje Saludable Estable (Bueno)',
            tier: 'bueno',
            healthyPct: 74,
            chlorosisPct: 8,
            necrosisPct: 3,
            mildewPct: 4,
            holePct: 0.5,
            avgExg: 36
        },
        {
            id: 'proto_mild_water_stress',
            label: 'Estrés Hídrico / Térmico Leve',
            tier: 'medio',
            healthyPct: 56,
            chlorosisPct: 14,
            necrosisPct: 4,
            mildewPct: 4,
            holePct: 0.5,
            avgExg: 20
        },
        {
            id: 'proto_early_chlorosis',
            label: 'Clorosis Inicial (Carencia Leve de N/Fe)',
            tier: 'medio',
            healthyPct: 54,
            chlorosisPct: 19,
            necrosisPct: 4,
            mildewPct: 3,
            holePct: 0.5,
            avgExg: 22
        },
        {
            id: 'proto_early_spot',
            label: 'Inicio de Mancha Foliar (Preventivo)',
            tier: 'medio',
            healthyPct: 60,
            chlorosisPct: 10,
            necrosisPct: 8,
            mildewPct: 3,
            holePct: 0.5,
            avgExg: 30
        },
        {
            id: 'proto_severe_chlorosis',
            label: 'Clorosis Avanzada / Virosis',
            tier: 'malo',
            healthyPct: 38,
            chlorosisPct: 34,
            necrosisPct: 9,
            mildewPct: 4,
            holePct: 0.5,
            avgExg: 10
        },
        {
            id: 'proto_rust_pustules',
            label: 'Roya Activa (Pústulas Anaranjadas/Rojizas)',
            tier: 'malo',
            healthyPct: 42,
            chlorosisPct: 16,
            necrosisPct: 20,
            mildewPct: 3,
            holePct: 0.5,
            avgExg: 18
        },
        {
            id: 'proto_blight_necrosis',
            label: 'Tizón / Antracnosis (Necrosis Foliar)',
            tier: 'malo',
            healthyPct: 40,
            chlorosisPct: 14,
            necrosisPct: 22,
            mildewPct: 3,
            holePct: 1,
            avgExg: 16
        },
        {
            id: 'proto_mildew_thrips',
            label: 'Oídio (Cenicilla) / Ataque de Trips',
            tier: 'malo',
            healthyPct: 48,
            chlorosisPct: 11,
            necrosisPct: 5,
            mildewPct: 22,
            holePct: 0.5,
            avgExg: 22
        },
        {
            id: 'proto_chewing_holes',
            label: 'Perforaciones por Plagas Masticadoras (Hoyos)',
            tier: 'malo',
            healthyPct: 58,
            chlorosisPct: 8,
            necrosisPct: 6,
            mildewPct: 2,
            holePct: 11,
            avgExg: 34
        },
        {
            id: 'proto_critical_decline',
            label: 'Estado Crítico / Declive Foliar Severo',
            tier: 'muy_malo',
            healthyPct: 18,
            chlorosisPct: 26,
            necrosisPct: 36,
            mildewPct: 5,
            holePct: 4,
            avgExg: 4
        }
    ];

    function matchClosestPrototype(stats) {
        let best = PLANT_PROTOTYPE_MEMORY[1];
        let bestDist = Infinity;

        for (const proto of PLANT_PROTOTYPE_MEMORY) {
            const dHealthy = (stats.healthyPct - proto.healthyPct) * 1.1;
            const dChlor = (stats.chlorosisPct - proto.chlorosisPct) * 1.3;
            const dNecro = (stats.necrosisPct - proto.necrosisPct) * 1.65;
            const dMild = (stats.mildewPct - proto.mildewPct) * 1.35;
            const dHole = (stats.holePct - proto.holePct) * 2.1;
            const dExg = ((stats.avgExg || 0) - proto.avgExg) * 0.45;

            const dist = Math.sqrt(
                dHealthy * dHealthy +
                dChlor * dChlor +
                dNecro * dNecro +
                dMild * dMild +
                dHole * dHole +
                dExg * dExg
            );
            if (dist < bestDist) {
                bestDist = dist;
                best = proto;
            }
        }
        return { proto: best, dist: bestDist };
    }

    function computeHealthScore(stats) {
        const penalty =
            stats.necrosisPct * 2.25 +
            stats.holePct * 3.8 +
            stats.chlorosisPct * 1.65 +
            stats.mildewPct * 1.85 +
            Math.max(0, 75 - stats.healthyPct) * 0.55;
        return Math.max(0, Math.min(100, Math.round(100 - penalty)));
    }

    /**
     * Clasifica estadísticas espectrales en una amplia gama diagnóstica:
     * Excelente -> Bueno -> Medio/Preventivo -> Malo -> Muy Malo/Crítico.
     */
    function classifySpectralStats(stats) {
        const s = {
            healthyPct: Number(stats.healthyPct || 0),
            chlorosisPct: Number(stats.chlorosisPct || 0),
            necrosisPct: Number(stats.necrosisPct || 0),
            mildewPct: Number(stats.mildewPct || 0),
            holePct: Number(stats.holePct || 0),
            holeComponents: Number(stats.holeComponents !== undefined ? stats.holeComponents : (stats.holePct >= 4 ? 2 : 0)),
            fragmentationPct: Number(stats.fragmentationPct || 0),
            rustRatio: Number(stats.rustRatio || 0),
            avgExg: Number(stats.avgExg || 0),
            avgNgrdi: Number(stats.avgNgrdi || 0)
        };

        const { proto, dist } = matchClosestPrototype(s);
        const healthScorePct = computeHealthScore(s);
        const damagedTotalPct = s.necrosisPct + s.chlorosisPct + s.mildewPct + s.holePct;
        const hasRealHoles = s.holePct >= 4.2 && s.holeComponents >= 2;

        let diagnosis = 'Planta Saludable con Buen Vigor Vegetativo';
        let healthStatus = 'PLANTA BUENA / SALUDABLE';
        let probableAgent = 'Actividad fotosintética estable sin lesiones patológicas activas';
        let severity = 'healthy';
        let confidence = 84;
        let recommendation = 'Mantener el plan regular de riego y monitoreo preventivo semanal en campo.';

        // 1. MUY MALO / CRÍTICO
        if (hasRealHoles && s.holePct >= 12 && (s.necrosisPct >= 14 || s.chlorosisPct >= 18)) {
            diagnosis = 'Plaga Severa Combinada (Perforaciones Múltiples y Necrosis)';
            healthStatus = 'ESTADO CRÍTICO (MUY MALO)';
            probableAgent = 'Defoliadores agresivos (gusano cogollero/escarabajos) con infección secundaria en heridas';
            severity = 'critical';
            confidence = Math.min(96, Math.round(78 + s.holePct * 0.6 + s.necrosisPct * 0.4));
            recommendation = 'Intervención inmediata: control biológico nocturno con Bacillus thuringiensis + fungicida preventivo en bordes dañados y retiro de tejido colapsado.';
        } else if (s.necrosisPct >= 25 || (s.necrosisPct + s.chlorosisPct) >= 56 || s.healthyPct < 28) {
            diagnosis = s.rustRatio >= 0.34
                ? 'Estado Crítico: Roya Severa y Defoliación Inminente'
                : 'Estado Crítico: Necrosis Severa / Declive Fisiológico';
            healthStatus = 'ESTADO CRÍTICO (MUY MALO)';
            probableAgent = s.rustRatio >= 0.34
                ? 'Basidiomiceto avanzado (Puccinia spp. / Roya severa)'
                : 'Tizón tardío/temprano avanzado o colapso vascular radicular severo';
            severity = 'critical';
            confidence = Math.min(96, Math.round(78 + s.necrosisPct * 0.45));
            recommendation = 'Aislar plantas muy afectadas, podar hojas necróticas fuera del lote, suspender riego por aspersión y aplicar fungicida sistémico autorizado.';
        // 2. MALO / ATENCIÓN INMEDIATA
        } else if (hasRealHoles) {
            diagnosis = 'Daño por Plagas Masticadoras / Perforaciones Foliares (Hoyos)';
            healthStatus = 'PLANTA CON DAÑO ACTIVO (MALO)';
            probableAgent = 'Larvas lepidópteras (Spodoptera/gusanos cortadores), crisomélidos o babosas';
            severity = s.holePct >= 14 ? 'critical' : 'warning';
            confidence = Math.min(95, Math.round(74 + s.holePct * 1.1));
            recommendation = 'Inspeccionar el envés de las hojas al atardecer/noche; aplicar Bacillus thuringiensis (Bt) o extracto de Neem y trampas físicas.';
        } else if (s.mildewPct >= 14 && (s.healthyPct < 72 || s.necrosisPct >= 3 || s.avgExg < 45)) {
            diagnosis = 'Oídio (Cenicilla Polvorienta) o Ataque de Trips / Mosca Blanca';
            healthStatus = s.mildewPct >= 24 ? 'PLANTA ENFERMA SEVERA (MALO)' : 'PLANTA CON DAÑO ACTIVO (MALO)';
            probableAgent = 'Hongo ectoparásito (Oidium spp.) o succión epidérmica por trips/áfidos';
            severity = s.mildewPct >= 24 ? 'critical' : 'warning';
            confidence = Math.min(92, Math.round(70 + s.mildewPct * 0.85));
            recommendation = 'Mejorar ventilación del dosel, evitar exceso de nitrógeno y aplicar azufre micronizado o jabón potásico en horarios frescos.';
        } else if (s.necrosisPct >= 12) {
            if (s.rustRatio >= 0.34) {
                diagnosis = 'Infección Fúngica Activa: Roya / Pústulas Foliares';
                healthStatus = 'PLANTA ENFERMA (MALO)';
                probableAgent = 'Roya foliar (Puccinia / Uromyces) o quemadura mineral avanzada';
                severity = 'warning';
                confidence = Math.min(93, Math.round(72 + s.necrosisPct * 0.8));
                recommendation = 'Reducir humedad foliar, retirar hojas basales infectadas y aplicar fungicida cúprico o triazol según etapa fenológica.';
            } else {
                diagnosis = 'Necrosis Foliar Activa (Tizón / Antracnosis)';
                healthStatus = 'PLANTA ENFERMA (MALO)';
                probableAgent = 'Alternaria, Phytophthora o Colletotrichum en lesiones necróticas';
                severity = 'warning';
                confidence = Math.min(93, Math.round(72 + s.necrosisPct * 0.8));
                recommendation = 'Aplicar riego únicamente a la raíz, desinfectar herramientas de poda y usar fungicida de contacto/sistémico autorizado.';
            }
        } else if (s.chlorosisPct >= 23) {
            diagnosis = 'Clorosis Moderada a Severa (Déficit Nutricional o Virosis)';
            healthStatus = 'PLANTA CON ESTRÉS SEVERO (MALO)';
            probableAgent = 'Deficiencia marcada de Nitrógeno/Magnesio/Hierro, asfixia radicular o virus mosaico';
            severity = 'warning';
            confidence = Math.min(92, Math.round(70 + s.chlorosisPct * 0.65));
            recommendation = 'Verificar drenaje y pH del suelo; aplicar fertilización foliar con quelatos (Fe/Mg) y revisar presencia de vectores (mosca blanca).';
        // 3. MEDIO / PREVENTIVO
        } else if (s.chlorosisPct >= 12) {
            diagnosis = 'Clorosis Inicial / Carencia Nutricional Temprana (N o Fe)';
            healthStatus = 'ESTADO MEDIO / PREVENTIVO';
            probableAgent = 'Reducción incipiente de clorofila por falta leve de Nitrógeno, Magnesio o Hierro';
            severity = 'warning';
            confidence = Math.min(89, Math.round(68 + s.chlorosisPct * 0.8));
            recommendation = 'Reforzar nutrición nitrogenada/foliar equilibrada y verificar que no exista encharcamiento en la zona radicular.';
        } else if (s.necrosisPct >= 5.5) {
            diagnosis = 'Inicio de Mancha Foliar / Estrés Patogénico Leve';
            healthStatus = 'ESTADO MEDIO / PREVENTIVO';
            probableAgent = 'Lesiones focales tempranas (Alternaria/Cercospora leve o roce mecánico)';
            severity = 'warning';
            confidence = Math.min(87, Math.round(66 + s.necrosisPct * 1.4));
            recommendation = 'Retirar manualmente las hojas puntuales con manchas, evitar mojar el follaje y aplicar biofungicida preventivo (Trichoderma/cobre suave).';
        } else if (s.holePct >= 2.0 && s.holeComponents >= 2) {
            diagnosis = 'Mordeduras Menores o Daño Mecánico Leve';
            healthStatus = 'ESTADO MEDIO / PREVENTIVO';
            probableAgent = 'Insecto masticador ocasional o daño físico leve por viento/granizo';
            severity = 'warning';
            confidence = 78;
            recommendation = 'Monitorear nuevas hojas durante 48 horas; si aparecen más perforaciones, aplicar bioinsecticida preventivo.';
        } else if (s.avgExg < 27 && (s.chlorosisPct >= 7 || damagedTotalPct >= 14)) {
            diagnosis = 'Estrés Hídrico o Térmico Leve';
            healthStatus = 'ESTADO MEDIO / PREVENTIVO';
            probableAgent = 'Pérdida leve de reflectancia clorofílica por calor excesivo o déficit hídrico';
            severity = 'warning';
            confidence = 80;
            recommendation = 'Ajustar frecuencia de riego en horas frescas (mañana temprano) y evaluar sombreado o cobertura vegetal (mulch).';
        // 4. ÓPTIMO / EXCELENTE Y BUENO
        } else if (s.healthyPct >= 78 && s.necrosisPct < 2.8 && s.chlorosisPct < 7 && s.holePct < 1.5 && s.avgExg >= 42) {
            diagnosis = 'Follaje Excelente y Alto Vigor Clorofílico';
            healthStatus = 'PLANTA EXCELENTE (ÓPTIMA)';
            probableAgent = 'Densidad óptima de clorofila, lámina foliar íntegra y cero síntomas patológicos';
            severity = 'healthy';
            confidence = Math.min(97, Math.round(80 + (s.healthyPct - 75) * 0.65));
            recommendation = 'Cultivo en condición óptima. Mantener manejo agronómico actual y monitoreo rutinario.';
        } else {
            diagnosis = s.healthyPct >= 62
                ? 'Planta Saludable con Buen Vigor Vegetativo'
                : 'Follaje Funcional Estable (Madurez Fisiológica Normal)';
            healthStatus = 'PLANTA BUENA / SALUDABLE';
            probableAgent = 'Tejido vegetal funcional con variaciones normales de luz/sombra sin patología activa';
            severity = 'healthy';
            confidence = Math.min(94, Math.round(74 + Math.max(0, s.healthyPct - 50) * 0.45));
            recommendation = 'Planta en buen estado general. Mantener calendario de riego, nutrición base y vigilancia preventiva.';
        }

        // Ajuste sutil de confianza según cercanía a prototipo en memoria local
        confidence = Math.max(66, Math.min(97, Math.round(confidence - Math.min(10, dist * 0.14))));

        return {
            diagnosis,
            healthStatus,
            healthScorePct,
            probableAgent,
            prototypeMatch: proto.label,
            severity,
            confidence,
            recommendation,
            metrics: {
                healthyPct: Number(s.healthyPct.toFixed(1)),
                chlorosisPct: Number(s.chlorosisPct.toFixed(1)),
                necrosisPct: Number(s.necrosisPct.toFixed(1)),
                mildewPct: Number(s.mildewPct.toFixed(1)),
                holePct: Number(s.holePct.toFixed(1)),
                holeComponents: s.holeComponents,
                fragmentationPct: Number(s.fragmentationPct.toFixed(1)),
                avgExg: Number(s.avgExg.toFixed(1)),
                avgNgrdi: Number(s.avgNgrdi.toFixed(3))
            }
        };
    }

    /**
     * Clasifica cada pixel de forma inclusiva para iluminación natural (sol + sombra)
     * sin absorber clorosis amarilla ni manchas marrones/roya dentro de tejido sano.
     *  0 = Fondo / sombra profunda / cielo / pared / suelo neutro
     *  1 = Tejido verde sano (clorofila activa)
     *  2 = Clorosis / amarillamiento
     *  3 = Necrosis / roya / mancha oscura patológica
     *  4 = Polvo blanquecino / brillo claro / posible oídio
     */
    function segmentPixel(r, g, b, a) {
        if (a < 90) return { cls: 0, exg: 0, ngrdi: 0, isRust: false, bright: 0 };

        const bright = (r + g + b) / 3;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const exg = 2 * g - r - b;
        const ngrdi = (g - r) / (g + r + 1);

        // Fondo muy oscuro (sombra profunda o fondo negro)
        if (bright < 18) {
            return { cls: 0, exg, ngrdi, isRust: false, bright };
        }

        // Roya anaranjada/ferrosa y Necrosis marrón (evaluar antes de clorosis para no absorber naranja como amarillo)
        const isRust = r > g + 22 && r > b + 28 && g >= b && bright >= 35 && bright <= 198;
        if (
            isRust ||
            (r >= g + 14 && g >= b - 3 && bright >= 20 && bright <= 148 && sat >= 0.18)
        ) {
            return { cls: 3, exg, ngrdi, isRust, bright };
        }

        // Clorosis (amarillo cálido o verde-lima pálido, acotado para no capturar naranja/marrón)
        const yellowStrength = (r + g) * 0.5 - b;
        if (
            r >= g - 5 &&
            r - g <= 26 &&
            g >= r * 0.74 &&
            g >= 95 &&
            yellowStrength >= 20 &&
            g >= b + 14 &&
            ngrdi <= 0.045 &&
            sat >= 0.22
        ) {
            return { cls: 2, exg, ngrdi, isRust: false, bright };
        }

        // Tejido sano verde (incluye verde intenso al sol y verde oliva/oscuro en sombra)
        if (
            (g >= r && g > b + 3 && exg >= 3 && bright >= 20 && bright <= 225) ||
            (g >= r - 2 && g > b + 8 && ngrdi >= -0.025 && sat >= 0.12 && bright >= 22 && bright <= 175)
        ) {
            return { cls: 1, exg, ngrdi, isRust: false, bright };
        }

        // Blanco / gris claro (oídio o fondo claro/brillo especular; el BFS decidirá si es fondo)
        if (bright >= 170 && sat <= 0.20) {
            return { cls: 4, exg, ngrdi, isRust: false, bright };
        }

        return { cls: 0, exg, ngrdi, isRust: false, bright };
    }

    /**
     * Detecta perforaciones REALES mediante BFS desde los 4 bordes de la imagen.
     * Todo espacio conectado al borde exterior (pared, cielo, suelo, huecos entre hojas)
     * queda marcado como fondo exterior y JAMÁS se cuenta como hoyo.
     * Solo cavidades interiores completamente cerradas por tejido foliar califican como hoyos.
     */
    function detectEnclosedHolePixels(pixelClass, W, H, tissuePixels, brightArr) {
        const totalPx = W * H;
        const outerBg = new Uint8Array(totalPx);
        const holeMask = new Uint8Array(totalPx);
        const visited = new Uint8Array(totalPx);
        const queue = new Int32Array(totalPx);

        const isBarrier = (p) => {
            const c = pixelClass[p];
            if (c >= 1 && c <= 3) return true;
            if (c === 4 && brightArr[p] < 185) return true;
            return false;
        };

        // 1. BFS 4-conectado desde el perímetro para marcar TODO fondo exterior e inter-foliar
        let qHead = 0;
        let qTail = 0;
        const enqueueOuter = (p) => {
            if (!outerBg[p] && !isBarrier(p)) {
                outerBg[p] = 1;
                queue[qTail++] = p;
            }
        };

        for (let x = 0; x < W; x++) {
            enqueueOuter(x);
            enqueueOuter((H - 1) * W + x);
        }
        for (let y = 0; y < H; y++) {
            enqueueOuter(y * W);
            enqueueOuter(y * W + (W - 1));
        }

        while (qHead < qTail) {
            const p = queue[qHead++];
            const x = p % W;
            const y = (p - x) / W;

            if (x > 0) enqueueOuter(p - 1);
            if (x < W - 1) enqueueOuter(p + 1);
            if (y > 0) enqueueOuter(p - W);
            if (y < H - 1) enqueueOuter(p + W);
        }

        // 2. Agrupar cavidades interiores cerradas y descartar micro-ruido o huecos enormes entre ramas
        let holeCount = 0;
        let holeComponents = 0;
        const compBuf = new Int32Array(totalPx);
        const minCompPx = Math.max(6, Math.round(tissuePixels * 0.0005));
        const maxSingleHolePx = Math.max(85, Math.round(tissuePixels * 0.065));

        for (let i = 0; i < totalPx; i++) {
            if (outerBg[i] || isBarrier(i) || visited[i]) continue;

            let cHead = 0;
            let cTail = 0;
            visited[i] = 1;
            compBuf[cTail++] = i;

            while (cHead < cTail) {
                const p = compBuf[cHead++];
                const x = p % W;
                const y = (p - x) / W;

                const neighbors = [];
                if (x > 0) neighbors.push(p - 1);
                if (x < W - 1) neighbors.push(p + 1);
                if (y > 0) neighbors.push(p - W);
                if (y < H - 1) neighbors.push(p + W);

                for (const np of neighbors) {
                    if (!visited[np] && !outerBg[np] && !isBarrier(np)) {
                        visited[np] = 1;
                        compBuf[cTail++] = np;
                    }
                }
            }

            if (cTail >= minCompPx && cTail <= maxSingleHolePx) {
                holeComponents++;
                holeCount += cTail;
                for (let k = 0; k < cTail; k++) {
                    holeMask[compBuf[k]] = 1;
                }
            }
        }

        return { outerBg, holeMask, holeCount, holeComponents };
    }

    /**
     * Analiza una imagen base64/URL usando Canvas 2D y genera overlay espectral + diagnóstico.
     */
    function analyzeLeafImage(base64Url) {
        return new Promise((resolve, reject) => {
            if (typeof Image === 'undefined' || typeof document === 'undefined') {
                reject(new Error('Canvas API no disponible fuera del navegador.'));
                return;
            }
            const img = new Image();
            img.onload = () => {
                try {
                    const W = 220;
                    const H = Math.max(120, Math.round((img.height / (img.width || 1)) * W));

                    const canvas = document.createElement('canvas');
                    canvas.width = W;
                    canvas.height = H;
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    ctx.drawImage(img, 0, 0, W, H);

                    const imgData = ctx.getImageData(0, 0, W, H);
                    const data = imgData.data;
                    const totalPx = W * H;

                    const pixelClass = new Uint8Array(totalPx);
                    const brightArr = new Uint8Array(totalPx);
                    let healthyCount = 0;
                    let chlorosisCount = 0;
                    let necrosisCount = 0;
                    let rustCount = 0;
                    let sumExg = 0;
                    let sumNgrdi = 0;

                    for (let p = 0; p < totalPx; p++) {
                        const i = p * 4;
                        const seg = segmentPixel(data[i], data[i + 1], data[i + 2], data[i + 3]);
                        pixelClass[p] = seg.cls;
                        brightArr[p] = Math.min(255, Math.max(0, Math.round(seg.bright)));

                        if (seg.cls >= 1 && seg.cls <= 3) {
                            sumExg += seg.exg;
                            sumNgrdi += seg.ngrdi;
                            if (seg.cls === 1) healthyCount++;
                            else if (seg.cls === 2) chlorosisCount++;
                            else if (seg.cls === 3) {
                                necrosisCount++;
                                if (seg.isRust) rustCount++;
                            }
                        }
                    }

                    // Descartar suelo/maceta marrón en bordes si NO toca ningún tejido verde/amarillo
                    const visitedSoil = new Uint8Array(totalPx);
                    const soilQueue = new Int32Array(totalPx);
                    for (let p = 0; p < totalPx; p++) {
                        if (pixelClass[p] !== 3 || visitedSoil[p]) continue;
                        const x0 = p % W;
                        const y0 = (p - x0) / W;
                        if (x0 !== 0 && x0 !== W - 1 && y0 !== 0 && y0 !== H - 1) continue;

                        let sHead = 0;
                        let sTail = 0;
                        let touchesLeaf = false;
                        visitedSoil[p] = 1;
                        soilQueue[sTail++] = p;

                        while (sHead < sTail) {
                            const cp = soilQueue[sHead++];
                            const cx = cp % W;
                            const cy = (cp - cx) / W;
                            const nbs = [];
                            if (cx > 0) nbs.push(cp - 1);
                            if (cx < W - 1) nbs.push(cp + 1);
                            if (cy > 0) nbs.push(cp - W);
                            if (cy < H - 1) nbs.push(cp + W);

                            for (const np of nbs) {
                                if (pixelClass[np] === 1 || pixelClass[np] === 2) {
                                    touchesLeaf = true;
                                } else if (pixelClass[np] === 3 && !visitedSoil[np]) {
                                    visitedSoil[np] = 1;
                                    soilQueue[sTail++] = np;
                                }
                            }
                        }

                        if (!touchesLeaf) {
                            for (let k = 0; k < sTail; k++) {
                                pixelClass[soilQueue[k]] = 0;
                                necrosisCount--;
                            }
                        }
                    }
                    necrosisCount = Math.max(0, necrosisCount);

                    const rawTissue = healthyCount + chlorosisCount + necrosisCount;
                    if (rawTissue < Math.max(40, totalPx * 0.015)) {
                        resolve({
                            diagnosis: 'Sin Tejido Vegetal Suficiente Detectado',
                            healthStatus: 'IMAGEN NO FOLIAR O MUY LEJANA',
                            healthScorePct: 0,
                            probableAgent: 'La fotografía no contiene suficiente área de hojas para análisis espectral confiable',
                            prototypeMatch: 'Sin coincidencia foliar',
                            severity: 'warning',
                            confidence: 45,
                            recommendation: 'Acércate más a la planta o enfoca directamente las hojas con buena luz natural para obtener un diagnóstico preciso.',
                            metrics: { healthyPct: 0, chlorosisPct: 0, necrosisPct: 0, mildewPct: 0, holePct: 0, holeComponents: 0, fragmentationPct: 0, avgExg: 0, avgNgrdi: 0 },
                            overlayDataUrl: canvas.toDataURL('image/png')
                        });
                        return;
                    }

                    const { outerBg, holeMask, holeCount, holeComponents } =
                        detectEnclosedHolePixels(pixelClass, W, H, rawTissue, brightArr);

                    // Solo contar posibles zonas blanquecinas (oídio/brillo) que NO son fondo exterior
                    let mildewCount = 0;
                    for (let p = 0; p < totalPx; p++) {
                        if (pixelClass[p] === 4 && !outerBg[p] && !holeMask[p] && brightArr[p] < 240) {
                            mildewCount++;
                        }
                    }

                    // Descuento de brillo especular sobre hojas muy sanas
                    const rawHealthyShare = (healthyCount / rawTissue) * 100;
                    const avgExg = sumExg / rawTissue;
                    const avgNgrdi = sumNgrdi / rawTissue;
                    if (rawHealthyShare >= 75 && avgExg >= 42 && mildewCount / (rawTissue + mildewCount) < 0.08) {
                        mildewCount = 0;
                    }

                    // Fragmentación foliar (transiciones horizontales dentro de banda central)
                    let transitions = 0;
                    let rowChecks = 0;
                    for (let y = Math.round(H * 0.25); y < Math.round(H * 0.75); y += 2) {
                        let prev = 0;
                        for (let x = 0; x < W; x++) {
                            const cur = pixelClass[y * W + x] > 0 ? 1 : 0;
                            if (x > 0 && cur !== prev) transitions++;
                            prev = cur;
                            rowChecks++;
                        }
                    }
                    const fragmentationPct = rowChecks > 0 ? (transitions / rowChecks) * 100 : 0;

                    const totalAnalyzed = rawTissue + mildewCount + holeCount;
                    const stats = {
                        healthyPct: (healthyCount / totalAnalyzed) * 100,
                        chlorosisPct: (chlorosisCount / totalAnalyzed) * 100,
                        necrosisPct: (necrosisCount / totalAnalyzed) * 100,
                        mildewPct: (mildewCount / totalAnalyzed) * 100,
                        holePct: (holeCount / totalAnalyzed) * 100,
                        holeComponents,
                        fragmentationPct,
                        rustRatio: necrosisCount > 0 ? rustCount / necrosisCount : 0,
                        avgExg,
                        avgNgrdi
                    };

                    const report = classifySpectralStats(stats);

                    // Generar overlay visual limpio: solo pinta daño real detectado
                    const outImg = ctx.createImageData(W, H);
                    const out = outImg.data;
                    const paintHoles = holeCount > 0 && holeComponents >= 2;

                    for (let p = 0; p < totalPx; p++) {
                        const i = p * 4;
                        const r = data[i], g = data[i + 1], b = data[i + 2];
                        const cls = pixelClass[p];

                        if (paintHoles && holeMask[p]) {
                            // Magenta nítido únicamente sobre perforaciones interiores reales
                            out[i] = 225; out[i + 1] = 29; out[i + 2] = 72; out[i + 3] = 255;
                        } else if (cls === 1) {
                            // Verde realzado sutil en tejido sano
                            out[i] = Math.round(r * 0.78);
                            out[i + 1] = Math.min(255, Math.round(g * 0.78 + 50));
                            out[i + 2] = Math.round(b * 0.78);
                            out[i + 3] = 255;
                        } else if (cls === 2) {
                            // Ámbar suave en clorosis
                            out[i] = Math.min(255, Math.round(r * 0.5 + 125));
                            out[i + 1] = Math.min(255, Math.round(g * 0.5 + 95));
                            out[i + 2] = Math.round(b * 0.35);
                            out[i + 3] = 255;
                        } else if (cls === 3) {
                            // Rojo-naranja alerta en necrosis / roya
                            out[i] = Math.min(255, Math.round(r * 0.4 + 150));
                            out[i + 1] = Math.round(g * 0.25);
                            out[i + 2] = Math.round(b * 0.25);
                            out[i + 3] = 255;
                        } else if (cls === 4 && !outerBg[p] && !holeMask[p] && report.metrics.mildewPct >= 14) {
                            // Violeta suave solo si hay oídio significativo
                            out[i] = 168; out[i + 1] = 85; out[i + 2] = 247; out[i + 3] = 255;
                        } else {
                            // Fondo exterior / espacio entre hojas intacto y atenuado
                            out[i] = Math.round(r * 0.85);
                            out[i + 1] = Math.round(g * 0.85);
                            out[i + 2] = Math.round(b * 0.85);
                            out[i + 3] = 255;
                        }
                    }

                    ctx.putImageData(outImg, 0, 0);
                    report.overlayDataUrl = canvas.toDataURL('image/png');
                    resolve(report);
                } catch (err) {
                    reject(err);
                }
            };
            img.onerror = () => reject(new Error('No se pudo decodificar la imagen para Edge Vision.'));
            img.src = base64Url;
        });
    }

    return {
        PLANT_PROTOTYPE_MEMORY,
        classifySpectralStats,
        detectEnclosedHolePixels,
        segmentPixel,
        analyzeLeafImage
    };
}));
