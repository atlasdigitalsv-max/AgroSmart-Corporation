(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroEdgeVision = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Clasificación fitosanitaria determinista basada en índices espectrales RGB foliares
     * (ExG, NGRDI, Clorosis, Necrosis/Roya/Tizón y Cenicilla/Oídio/Plagas chupadoras).
     * Nunca etiqueta como sano un cultivo cuyo tejido verde sano caiga por debajo del 65%
     * o presente daño combinado >= 22%.
     */
    function classifySpectralStats(stats) {
        const healthyPct = Number(stats.healthyPct || 0);
        const chlorosisPct = Number(stats.chlorosisPct || 0);
        const necrosisPct = Number(stats.necrosisPct || 0);
        const mildewPct = Number(stats.mildewPct || 0);
        const rustRatio = Number(stats.rustRatio || 0);
        const avgExg = Number(stats.avgExg || 0);
        const avgNgrdi = Number(stats.avgNgrdi || 0);
        const damagedTotalPct = chlorosisPct + necrosisPct + mildewPct;

        let diagnosis = 'Follaje Vigoroso y Sano';
        let probableAgent = 'Sin patógenos visibles ni estrés severo';
        let severity = 'healthy';
        let confidence = Math.min(96, Math.max(70, Math.round(72 + healthyPct * 0.22)));
        let recommendation = 'Mantener plan de fertilización y riego habitual. Vigor clorofílico óptimo.';

        if (necrosisPct >= 10) {
            if (rustRatio >= 0.35) {
                diagnosis = 'Roya / Pústulas Foliares Activas (Lesiones Ocre-Anaranjadas)';
                probableAgent = 'Hongos del orden Pucciniales (Roya del cafeto, maíz o frijol)';
                severity = necrosisPct >= 22 ? 'critical' : 'warning';
                confidence = Math.min(95, Math.round(74 + necrosisPct * 0.85));
                recommendation = 'Retirar hojas severamente afectadas, aplicar caldo bordelés o fungicida cúprico/biocontrol (Trichoderma / Bacillus subtilis) al atardecer y mejorar ventilación entre surcos.';
            } else {
                diagnosis = 'Necrosis Foliar Severa / Tizón o Antracnosis';
                probableAgent = 'Patógeno fúngico o bacteriano (Phytophthora, Alternaria o Colletotrichum)';
                severity = necrosisPct >= 22 ? 'critical' : 'warning';
                confidence = Math.min(95, Math.round(74 + necrosisPct * 0.85));
                recommendation = 'Podar tejido necrótico (quemado o marrón oscuro), suspender riego por aspersión nocturno, desinfectar herramientas y aplicar biofungicida preventivo.';
            }
        } else if (mildewPct >= 14) {
            diagnosis = 'Oídio (Cenicilla Polvorienta) o Raspado por Trips / Mosca Blanca';
            probableAgent = 'Hongo superficial blanco/cenizo o plaga chupadora en haz y envés';
            severity = mildewPct >= 28 ? 'critical' : 'warning';
            confidence = Math.min(92, Math.round(70 + mildewPct * 0.7));
            recommendation = 'Inspeccionar el envés con lupa buscando ninfas o micelio blanco. Aplicar bicarbonato potásico, azufre agrícola en horas frescas o jabón potásico + aceite de Neem.';
        } else if (chlorosisPct >= 16) {
            diagnosis = 'Clorosis Activa (Déficit Nutricional N/Fe/Mg o Virosis)';
            probableAgent = 'Pérdida marcada de clorofila o estrés por absorción radicular';
            severity = chlorosisPct >= 34 ? 'critical' : 'warning';
            confidence = Math.min(93, Math.round(70 + chlorosisPct * 0.65));
            recommendation = 'Si amarillea en hojas viejas sugiere déficit de Nitrógeno; en brotes nuevos revisa pH y aplica quelatos de Hierro/Magnesio. Verifica también ausencia de mosca blanca o pulgones.';
        } else if (healthyPct < 65 || damagedTotalPct >= 22 || avgExg < 10) {
            diagnosis = 'Estrés Vegetativo / Daño Mixto Detectado';
            probableAgent = 'Degradación foliar parcial combinada (estrés hídrico, térmico o inicio de plaga)';
            severity = healthyPct < 40 ? 'critical' : 'warning';
            confidence = Math.min(90, Math.max(72, Math.round(75 + (100 - healthyPct) * 0.18)));
            recommendation = 'El tejido verde sano está por debajo del umbral óptimo (<65%). Revisa humedad del suelo, envés foliar y raíces; realiza aplicación foliar bioestimulante y corrige lámina de riego.';
        }

        return {
            diagnosis,
            probableAgent,
            severity,
            confidence,
            recommendation,
            metrics: {
                healthyPct: Number(healthyPct.toFixed(1)),
                chlorosisPct: Number(chlorosisPct.toFixed(1)),
                necrosisPct: Number(necrosisPct.toFixed(1)),
                mildewPct: Number(mildewPct.toFixed(1)),
                avgExg: Number(avgExg.toFixed(2)),
                avgNgrdi: Number(avgNgrdi.toFixed(3))
            }
        };
    }

    /**
     * Analiza una imagen base64 en el navegador sin conexión usando segmentación espectral RGB.
     * Mapa diagnóstico: verde = tejido sano, ámbar = clorosis, rojo = necrosis/tizón/roya, cian = cenicilla/plaga blanca.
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

                let tissuePixels = 0;
                let healthyCount = 0;
                let chlorosisCount = 0;
                let necrosisCount = 0;
                let rustOrangeCount = 0;
                let mildewCount = 0;
                let exgSum = 0;
                let ngrdiSum = 0;

                for (let i = 0; i < d.length; i += 4) {
                    const r = d[i], g = d[i + 1], b = d[i + 2];
                    const exg = (2 * g) - r - b;
                    const ngrdi = (g - r) / (g + r + 1);
                    const brightness = (r + g + b) / 3;
                    const maxC = Math.max(r, g, b);
                    const minC = Math.min(r, g, b);
                    const chroma = maxC - minC;

                    // Excluir fondo blanco puro o sombra negra absoluta
                    if (brightness > 244 || brightness < 12) continue;

                    // 1. Tejido verde vigoroso sano
                    if (exg > 15 && g > r && g >= b && ngrdi > 0.01) {
                        healthyCount++;
                        tissuePixels++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i + 1] = Math.min(255, g + 18);
                        continue;
                    }

                    // 2. Clorosis amarilla / verde-amarillenta
                    if (r > 95 && g > 85 && (r - b) > 22 && g >= b + 10 && r >= g - 12) {
                        chlorosisCount++;
                        tissuePixels++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i] = 245; d[i + 1] = 175; d[i + 2] = 25;
                        continue;
                    }

                    // 3. Necrosis / Roya / Tizón / Manchas marrones u oscuras
                    const isBrownOrRust = (r > g + 6 && r > b + 12) || (r > 85 && g > 40 && g < 145 && b < 95 && r >= g);
                    const isDarkLesion = (brightness < 95 && chroma > 8 && g <= r + 4 && exg < 10);
                    if (isBrownOrRust || isDarkLesion) {
                        necrosisCount++;
                        tissuePixels++;
                        if (r > g * 1.18 && g > b * 1.15 && brightness > 65) {
                            rustOrangeCount++;
                        }
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i] = 232; d[i + 1] = 52; d[i + 2] = 52;
                        continue;
                    }

                    // 4. Manchas cenizas / oídio / daños blanquecinos dentro de hoja
                    if (chroma < 26 && brightness >= 145 && brightness <= 238) {
                        mildewCount++;
                        tissuePixels++;
                        exgSum += exg;
                        ngrdiSum += ngrdi;
                        d[i] = 56; d[i + 1] = 189; d[i + 2] = 248;
                    }
                }

                ctx.putImageData(frame, 0, 0);
                const denom = Math.max(1, tissuePixels);
                const result = classifySpectralStats({
                    healthyPct: (healthyCount / denom) * 100,
                    chlorosisPct: (chlorosisCount / denom) * 100,
                    necrosisPct: (necrosisCount / denom) * 100,
                    mildewPct: (mildewCount / denom) * 100,
                    rustRatio: necrosisCount > 0 ? rustOrangeCount / necrosisCount : 0,
                    avgExg: exgSum / denom,
                    avgNgrdi: ngrdiSum / denom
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
        classifySpectralStats,
        analyzeLeafImage
    };
}));
