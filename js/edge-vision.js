(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroEdgeVision = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Clasificación determinista basada en índices espectrales RGB foliares (ExG, NGRDI, Clorosis, Necrosis).
     */
    function classifySpectralStats(stats) {
        const healthyPct = Number(stats.healthyPct || 0);
        const chlorosisPct = Number(stats.chlorosisPct || 0);
        const necrosisPct = Number(stats.necrosisPct || 0);
        const avgExg = Number(stats.avgExg || 0);
        const avgNgrdi = Number(stats.avgNgrdi || 0);

        let diagnosis = 'Follaje Vigoroso y Sano';
        let severity = 'healthy';
        let confidence = Math.min(96, Math.max(68, Math.round(70 + healthyPct * 0.25)));
        let recommendation = 'Mantener plan de fertilización y riego habitual. Vigor clorofílico óptimo.';

        if (necrosisPct >= 14) {
            diagnosis = 'Posible Infección Fúngica / Necrosis Foliar (Roya o Tizón)';
            severity = 'critical';
            confidence = Math.min(95, Math.round(72 + necrosisPct * 0.9));
            recommendation = 'Aislar hojas severamente afectadas, evitar riego por aspersión nocturno y aplicar biocontrol (Trichoderma o caldo bordelés) en dosis técnica.';
        } else if (chlorosisPct >= 22) {
            diagnosis = 'Clorosis Activa (Posible Déficit de Nitrógeno / Hierro)';
            severity = 'warning';
            confidence = Math.min(93, Math.round(70 + chlorosisPct * 0.65));
            recommendation = 'Verificar pH del suelo y fraccionar aplicación nitrogenada o quelatos de hierro foliar al atardecer.';
        } else if (avgNgrdi < 0.02 && healthyPct < 35) {
            diagnosis = 'Estrés Hídrico o Escasa Cobertura Vegetal Detectada';
            severity = 'warning';
            confidence = 78;
            recommendation = 'Revisar humedad radicular de inmediato y validar si el enfoque de la cámara capturó la hoja completa.';
        }

        return {
            diagnosis,
            severity,
            confidence,
            recommendation,
            metrics: {
                healthyPct: Number(healthyPct.toFixed(1)),
                chlorosisPct: Number(chlorosisPct.toFixed(1)),
                necrosisPct: Number(necrosisPct.toFixed(1)),
                avgExg: Number(avgExg.toFixed(2)),
                avgNgrdi: Number(avgNgrdi.toFixed(3))
            }
        };
    }

    /**
     * Analiza una imagen base64 en el navegador sin conexión usando Canvas + Índices Espectrales RGB.
     * Genera mapa de calor diagnóstico superpuesto (verde = sano, ámbar = clorosis, rojo = necrosis).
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
                const totalPixels = W * H;

                let leafPixels = 0;
                let healthyCount = 0;
                let chlorosisCount = 0;
                let necrosisCount = 0;
                let exgSum = 0;
                let ngrdiSum = 0;

                for (let i = 0; i < d.length; i += 4) {
                    const r = d[i], g = d[i + 1], b = d[i + 2];
                    const exg = (2 * g) - r - b;
                    const ngrdi = (g - r) / (g + r + 1);

                    // Filtrar fondo blanco/cielo muy brillante o negro absoluto
                    const brightness = (r + g + b) / 3;
                    if (brightness > 242 || brightness < 18) continue;

                    leafPixels++;
                    exgSum += exg;
                    ngrdiSum += ngrdi;

                    // Detección espectral de tejido vegetal sano vs clorótico vs necrótico
                    if (exg > 18 && g > r && g > b) {
                        healthyCount++;
                        // Sutil realce esmeralda en mapa diagnóstico
                        d[i + 1] = Math.min(255, g + 22);
                    } else if (r > 110 && g > 95 && b < 110 && (r - b) > 30) {
                        chlorosisCount++;
                        // Resaltado ámbar
                        d[i] = 245; d[i + 1] = 175; d[i + 2] = 25;
                    } else if (r > b + 15 && r > g - 5 && brightness < 135) {
                        necrosisCount++;
                        // Resaltado rojo diagnóstico
                        d[i] = 235; d[i + 1] = 55; d[i + 2] = 55;
                    }
                }

                ctx.putImageData(frame, 0, 0);
                const denom = Math.max(1, leafPixels || totalPixels);
                const result = classifySpectralStats({
                    healthyPct: (healthyCount / denom) * 100,
                    chlorosisPct: (chlorosisCount / denom) * 100,
                    necrosisPct: (necrosisCount / denom) * 100,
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
