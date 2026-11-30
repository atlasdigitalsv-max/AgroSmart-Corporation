(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroEdgeVision = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Biblioteca en memoria de firmas espectrales y morfológicas de referencia
     * ("Plantas Buenas / Sanas" vs "Plantas Malas / Enfermas o Plagadas")
     * para clasificación determinista sin internet mediante vecino más cercano ponderado.
     */
    const PLANT_PROTOTYPE_MEMORY = [
        {
            id: 'healthy_vigorous',
            label: 'Planta Buena — Follaje Vigoroso y Sano',
            status: 'buena',
            features: { healthyPct: 88, chlorosisPct: 5, necrosisPct: 2, mildewPct: 0, holePct: 0.5, fragmentationPct: 2.0, avgExg: 42 }
        },
        {
            id: 'healthy_standard',
            label: 'Planta Buena — Follaje Activo Saludable',
            status: 'buena',
            features: { healthyPct: 75, chlorosisPct: 10, necrosisPct: 4, mildewPct: 2, holePct: 1.0, fragmentationPct: 2.8, avgExg: 28 }
        },
        {
            id: 'pest_chewed_holes',
            label: 'Planta Mala — Perforaciones / Hoyos por Insectos Masticadores',
            status: 'mala',
            features: { healthyPct: 55, chlorosisPct: 8, necrosisPct: 8, mildewPct: 1, holePct: 22.0, fragmentationPct: 11.0, avgExg: 22 }
        },
        {
            id: 'fungal_rust',
            label: 'Planta Mala — Roya Foliar (Pústulas Ocre-Anaranjadas)',
            status: 'mala',
            features: { healthyPct: 42, chlorosisPct: 24, necrosisPct: 30, mildewPct: 1, holePct: 1.5, fragmentationPct: 7.0, avgExg: 10 }
        },
        {
            id: 'fungal_blight_necrosis',
            label: 'Planta Mala — Necrosis / Tizón o Antracnosis',
            status: 'mala',
            features: { healthyPct: 36, chlorosisPct: 18, necrosisPct: 42, mildewPct: 2, holePct: 4.0, fragmentationPct: 8.5, avgExg: 6 }
        },
        {
            id: 'powdery_mildew_sucking',
            label: 'Planta Mala — Oídio (Cenicilla) o Raspado por Trips / Mosca Blanca',
            status: 'mala',
            features: { healthyPct: 48, chlorosisPct: 14, necrosisPct: 5, mildewPct: 30, holePct: 1.0, fragmentationPct: 6.5, avgExg: 12 }
        },
        {
            id: 'nutrient_chlorosis',
            label: 'Planta Mala — Clorosis Severa (Déficit N/Fe/Mg o Virosis)',
            status: 'mala',
            features: { healthyPct: 38, chlorosisPct: 52, necrosisPct: 7, mildewPct: 1, holePct: 1.0, fragmentationPct: 5.0, avgExg: 8 }
        },
        {
            id: 'mixed_severe_decline',
            label: 'Planta Mala — Deterioro Mixto y Pérdida de Vigor',
            status: 'mala',
            features: { healthyPct: 28, chlorosisPct: 25, necrosisPct: 22, mildewPct: 12, holePct: 10.0, fragmentationPct: 12.0, avgExg: 4 }
        }
    ];

    function matchPrototype(stats) {
        const weights = {
            healthyPct: 1.3,
            chlorosisPct: 1.1,
            necrosisPct: 1.4,
            mildewPct: 1.1,
            holePct: 2.0,
            fragmentationPct: 1.5,
            avgExg: 0.5
        };

        const ranked = PLANT_PROTOTYPE_MEMORY.map((proto) => {
            let sumSq = 0;
            for (const key of Object.keys(weights)) {
                const diff = (Number(stats[key] || 0) - proto.features[key]) * weights[key];
                sumSq += diff * diff;
            }
            return {
                id: proto.id,
                label: proto.label,
                status: proto.status,
                distance: Math.sqrt(sumSq)
            };
        }).sort((a, b) => a.distance - b.distance);

        const bestMatch = ranked[0];
        const bestGood = ranked.find(r => r.status === 'buena') || bestMatch;
        const bestBad = ranked.find(r => r.status === 'mala') || bestMatch;
        const ratioGood = bestGood.distance + bestBad.distance > 0
            ? Math.round((bestBad.distance / (bestGood.distance + bestBad.distance)) * 100)
            : 50;

        return {
            bestMatch,
            healthScorePct: ratioGood,
            prototypeMatch: bestMatch.label
        };
    }

    /**
     * Clasificación fitosanitaria determinista basada en memoria de referencia + índices espectrales
     * (ExG, NGRDI, Clorosis, Necrosis/Roya, Cenicilla y Perforaciones/Hoyos por plagas masticadoras).
     */
    function classifySpectralStats(stats) {
        const healthyPct = Number(stats.healthyPct || 0);
        const chlorosisPct = Number(stats.chlorosisPct || 0);
        const necrosisPct = Number(stats.necrosisPct || 0);
        const mildewPct = Number(stats.mildewPct || 0);
        const holePct = Number(stats.holePct || 0);
        const fragmentationPct = Number(stats.fragmentationPct || 0);
        const rustRatio = Number(stats.rustRatio || 0);
        const avgExg = Number(stats.avgExg || 0);
        const avgNgrdi = Number(stats.avgNgrdi || 0);
        const damagedTotalPct = chlorosisPct + necrosisPct + mildewPct + holePct;

        const protoResult = matchPrototype({
            healthyPct, chlorosisPct, necrosisPct, mildewPct, holePct, fragmentationPct, avgExg
        });

        let diagnosis = 'Follaje Vigoroso y Sano';
        let probableAgent = 'Sin patógenos visibles ni perforaciones';
        let healthStatus = 'PLANTA SANA (BUEN ESTADO)';
        let severity = 'healthy';
        let confidence = Math.min(96, Math.max(70, Math.round(72 + healthyPct * 0.22)));
        let recommendation = 'Mantener plan de fertilización y riego habitual. Vigor clorofílico óptimo.';

        if (holePct >= 3.5 || (holePct >= 2.0 && fragmentationPct >= 6.5)) {
            healthStatus = 'PLANTA CON DAÑO / PLAGA DETECTADA';
            diagnosis = 'Daño por Plagas Masticadoras / Perforaciones Foliares (Hoyos)';
            probableAgent = 'Escarabajos crisomélidos, gusanos defoliadores, orugas, hormigas arrieras o babosas';
            severity = holePct >= 12 || damagedTotalPct >= 30 ? 'critical' : 'warning';
            confidence = Math.min(96, Math.round(76 + Math.min(20, holePct * 1.1)));
            recommendation = 'Inspeccionar el envés foliar y tallos buscando orugas, escarabajos o babosas (especialmente al anochecer). Aplicar Bacillus thuringiensis (Bt) para larvas o extracto de Neem + ajo-ají cada 5 días.';
        } else if (necrosisPct >= 9) {
            healthStatus = 'PLANTA ENFERMA / DAÑO NECROTICO';
            if (rustRatio >= 0.35) {
                diagnosis = 'Roya / Pústulas Foliares Activas (Lesiones Ocre-Anaranjadas)';
                probableAgent = 'Hongos Pucciniales (Roya del cafeto, maíz o frijol)';
                severity = necrosisPct >= 20 ? 'critical' : 'warning';
                confidence = Math.min(95, Math.round(74 + necrosisPct * 0.85));
                recommendation = 'Podar hojas inferiores con pústulas, mejorar ventilación y aplicar caldo bordelés o biofungicida (Bacillus subtilis / Trichoderma) al atardecer.';
            } else {
                diagnosis = 'Necrosis Foliar / Tizón o Antracnosis';
                probableAgent = 'Patógeno fúngico o bacteriano (Phytophthora, Alternaria o Colletotrichum)';
                severity = necrosisPct >= 20 ? 'critical' : 'warning';
                confidence = Math.min(95, Math.round(74 + necrosisPct * 0.85));
                recommendation = 'Retirar y destruir tejido necrótico, evitar mojar follaje en la noche y aplicar cobre preventivo o biofungicida tras lluvias.';
            }
        } else if (mildewPct >= 14) {
            healthStatus = 'PLANTA CON DAÑO / INFECCIÓN FOLIAR';
            diagnosis = 'Oídio (Cenicilla Polvorienta) o Daño por Trips / Mosca Blanca';
            probableAgent = 'Hongo superficial blanquecino o succión de savia en envés';
            severity = mildewPct >= 26 ? 'critical' : 'warning';
            confidence = Math.min(92, Math.round(70 + mildewPct * 0.7));
            recommendation = 'Revisar envés con lupa. Aplicar bicarbonato potásico (5 g/L) o jabón potásico + aceite de Neem en horas frescas.';
        } else if (chlorosisPct >= 15) {
            healthStatus = 'PLANTA CON ESTRÉS / CLOROSIS';
            diagnosis = 'Clorosis Activa (Déficit Nutricional N/Fe/Mg o Virosis)';
            probableAgent = 'Pérdida de clorofila o estrés radicular / chupadores';
            severity = chlorosisPct >= 32 ? 'critical' : 'warning';
            confidence = Math.min(93, Math.round(70 + chlorosisPct * 0.65));
            recommendation = 'Evaluar hojas afectadas: viejas amarillas = Nitrógeno; brotes nuevos amarillos = Hierro/pH alto. Descartar pulgón o mosca blanca.';
        } else if (healthyPct < 65 || damagedTotalPct >= 22 || fragmentationPct >= 8.0 || protoResult.bestMatch.status === 'mala') {
            healthStatus = 'PLANTA CON DAÑO O ESTRÉS DETECTADO';
            diagnosis = protoResult.bestMatch.status === 'mala'
                ? protoResult.bestMatch.label.replace('Planta Mala — ', '')
                : 'Estrés Vegetativo / Degradación Foliar Detectada';
            probableAgent = 'Patrón foliar anómalo según firmas de referencia en memoria (tejido sano insuficiente o alta fragmentación)';
            severity = healthyPct < 42 || damagedTotalPct >= 35 ? 'critical' : 'warning';
            confidence = Math.min(91, Math.max(74, Math.round(75 + (100 - healthyPct) * 0.2)));
            recommendation = 'El perfil espectral y morfológico coincide con muestras con daño. Inspecciona perforaciones, envés foliar y humedad de raíz antes de aplicar tratamiento correctivo.';
        }

        return {
            diagnosis,
            healthStatus,
            probableAgent,
            prototypeMatch: protoResult.prototypeMatch,
            healthScorePct: severity === 'healthy' ? Math.max(70, protoResult.healthScorePct) : Math.min(45, protoResult.healthScorePct),
            severity,
            confidence,
            recommendation,
            metrics: {
                healthyPct: Number(healthyPct.toFixed(1)),
                chlorosisPct: Number(chlorosisPct.toFixed(1)),
                necrosisPct: Number(necrosisPct.toFixed(1)),
                mildewPct: Number(mildewPct.toFixed(1)),
                holePct: Number(holePct.toFixed(1)),
                fragmentationPct: Number(fragmentationPct.toFixed(1)),
                avgExg: Number(avgExg.toFixed(2)),
                avgNgrdi: Number(avgNgrdi.toFixed(3))
            }
        };
    }

    /**
     * Analiza una imagen base64 en el navegador sin conexión usando segmentación espectral + morfología de perforaciones.
     * Mapa diagnóstico: verde = tejido sano, ámbar = clorosis, rojo = necrosis/roya, cian = cenicilla, magenta = hoyos/mordeduras.
     */
    async function analyzeLeafImage(base64Url) {
        if (typeof document === 'undefined') {
            throw new Error('Canvas analysis requires browser DOM.');
        }

        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const W = 220;
                const H = Math.max(120, Math.round((img.height / img.width) * W));
                const canvas = document.createElement('canvas');
                canvas.width = W;
                canvas.height = H;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, W, H);

                const frame = ctx.getImageData(0, 0, W, H);
                const d = frame.data;
                const total = W * H;

                // Clases por pixel: 0 = no vegetal/fondo o hueco, 1 = sano, 2 = clorosis, 3 = necrosis/roya, 4 = cenicilla
                const pixelClass = new Uint8Array(total);
                let healthyCount = 0;
                let chlorosisCount = 0;
                let necrosisCount = 0;
                let rustOrangeCount = 0;
                let mildewCount = 0;
                let exgSum = 0;
                let ngrdiSum = 0;
                let tissuePixels = 0;

                for (let p = 0; p < total; p++) {
                    const i = p * 4;
                    const r = d[i], g = d[i + 1], b = d[i + 2];
                    const exg = (2 * g) - r - b;
                    const ngrdi = (g - r) / (g + r + 1);
                    const brightness = (r + g + b) / 3;
                    const chroma = Math.max(r, g, b) - Math.min(r, g, b);

                    if (brightness > 244 || brightness < 12) continue;

                    // 1. Tejido verde vigoroso sano
                    if (exg > 15 && g > r && g >= b && ngrdi > 0.01) {
                        pixelClass[p] = 1;
                        healthyCount++;
                        tissuePixels++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i + 1] = Math.min(255, g + 16);
                        continue;
                    }

                    // 2. Clorosis amarilla
                    if (r > 95 && g > 85 && (r - b) > 22 && g >= b + 10 && r >= g - 12) {
                        pixelClass[p] = 2;
                        chlorosisCount++;
                        tissuePixels++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i] = 245; d[i + 1] = 175; d[i + 2] = 25;
                        continue;
                    }

                    // 3. Necrosis / Roya / Tizón / Manchas marrón u oscuras
                    const isBrownOrRust = (r > g + 6 && r > b + 12) || (r > 85 && g > 40 && g < 145 && b < 95 && r >= g);
                    const isDarkLesion = (brightness < 95 && chroma > 8 && g <= r + 4 && exg < 10);
                    if (isBrownOrRust || isDarkLesion) {
                        pixelClass[p] = 3;
                        necrosisCount++;
                        tissuePixels++;
                        if (r > g * 1.18 && g > b * 1.15 && brightness > 65) rustOrangeCount++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i] = 232; d[i + 1] = 52; d[i + 2] = 52;
                        continue;
                    }

                    // 4. Manchas cenizas / blanquecinas (Oídio / raspado) - se validan dentro del envolvente foliar más abajo
                    if (chroma < 24 && brightness >= 145 && brightness <= 232) {
                        pixelClass[p] = 4;
                    }
                }

                // Análisis espacial de envolvente de la hoja para detectar HOYOS / PERFORACIONES interiores
                const rowMinX = new Int16Array(H).fill(W);
                const rowMaxX = new Int16Array(H).fill(-1);
                const colMinY = new Int16Array(W).fill(H);
                const colMaxY = new Int16Array(W).fill(-1);

                for (let y = 0; y < H; y++) {
                    for (let x = 0; x < W; x++) {
                        const cls = pixelClass[y * W + x];
                        if (cls >= 1 && cls <= 3) {
                            if (x < rowMinX[y]) rowMinX[y] = x;
                            if (x > rowMaxX[y]) rowMaxX[y] = x;
                            if (y < colMinY[x]) colMinY[x] = y;
                            if (y > colMaxY[x]) colMaxY[x] = y;
                        }
                    }
                }

                let holeCount = 0;
                let interiorGapTransitions = 0;

                for (let y = 1; y < H - 1; y++) {
                    if (rowMaxX[y] - rowMinX[y] < 12) continue;
                    let prevInsideNonZero = false;

                    for (let x = rowMinX[y] + 1; x < rowMaxX[y]; x++) {
                        const p = y * W + x;
                        const cls = pixelClass[p];
                        const enclosedVert = colMaxY[x] > y && colMinY[x] < y;

                        if (cls === 4 && enclosedVert) {
                            // Diferenciar perforación blanca brillante vs cenicilla superficial grisácea
                            const i = p * 4;
                            const bright = (d[i] + d[i + 1] + d[i + 2]) / 3;
                            if (bright >= 210) {
                                holeCount++;
                                d[i] = 217; d[i + 1] = 70; d[i + 2] = 239; // Magenta: agujero / mordedura
                            } else {
                                mildewCount++;
                                tissuePixels++;
                                d[i] = 56; d[i + 1] = 189; d[i + 2] = 248; // Cian: cenicilla
                            }
                            if (prevInsideNonZero) interiorGapTransitions++;
                            prevInsideNonZero = false;
                            continue;
                        }

                        if (cls === 0 && enclosedVert) {
                            // Hueco interior que deja ver fondo (blanco, cielo o fondo oscuro detrás de la hoja)
                            holeCount++;
                            const i = p * 4;
                            d[i] = 217; d[i + 1] = 70; d[i + 2] = 239;
                            if (prevInsideNonZero) interiorGapTransitions++;
                            prevInsideNonZero = false;
                        } else if (cls >= 1 && cls <= 3) {
                            if (!prevInsideNonZero) interiorGapTransitions++;
                            prevInsideNonZero = true;
                        }
                    }
                }

                ctx.putImageData(frame, 0, 0);
                const denom = Math.max(1, tissuePixels + holeCount);
                const leafDenom = Math.max(1, tissuePixels);
                const fragmentationPct = (interiorGapTransitions / Math.max(1, tissuePixels)) * 100;

                const result = classifySpectralStats({
                    healthyPct: (healthyCount / denom) * 100,
                    chlorosisPct: (chlorosisCount / denom) * 100,
                    necrosisPct: (necrosisCount / denom) * 100,
                    mildewPct: (mildewCount / denom) * 100,
                    holePct: (holeCount / denom) * 100,
                    fragmentationPct,
                    rustRatio: necrosisCount > 0 ? rustOrangeCount / necrosisCount : 0,
                    avgExg: exgSum / leafDenom,
                    avgNgrdi: ngrdiSum / leafDenom
                });

                resolve({
                    ...result,
                    heatmapUrl: canvas.toDataURL('image/png'),
                    analyzedOffline: true
                });
            };
            img.onerror = () => reject(new Error('No se pudo decodificar la imagen en Edge Vision.'));
            img.src = base64Url;
        });
    }

    return {
        PLANT_PROTOTYPE_MEMORY,
        classifySpectralStats,
        analyzeLeafImage
    };
}));
