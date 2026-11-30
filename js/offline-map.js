(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroOfflineMap = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Polígonos vectoriales simplificados de continentes/regiones para visualización cartográfica 100% offline
    const LAND_POLYGONS = [
        // Norteamérica + Centroamérica + Caribe continental aproximado
        [
            [-168, 65], [-160, 71], [-140, 70], [-125, 72], [-95, 71], [-80, 63], [-60, 52], [-53, 47],
            [-67, 44], [-76, 35], [-81, 25], [-83, 30], [-90, 29], [-97, 26], [-96, 19], [-90, 21],
            [-87, 21], [-88, 16], [-83, 15], [-83, 10], [-78, 8], [-80, 7], [-85, 10], [-89.5, 13.1],
            [-92.2, 14.5], [-105, 20], [-110, 24], [-117, 32], [-124, 42], [-125, 49], [-136, 58], [-152, 60]
        ],
        // Sudamérica
        [
            [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14], [-40, -22], [-48, -28],
            [-53, -34], [-63, -41], [-68, -54], [-73, -53], [-75, -46], [-72, -35], [-70, -18],
            [-77, -12], [-81, -5], [-79, 2]
        ],
        // Europa + África (simplificado)
        [
            [-9, 37], [-9, 43], [-2, 44], [2, 51], [10, 56], [24, 65], [40, 66], [42, 42], [28, 41],
            [24, 38], [15, 38], [10, 37], [34, 31], [43, 12], [51, 11], [40, -10], [34, -26],
            [20, -35], [14, -22], [12, -6], [8, 4], [-8, 4], [-17, 15], [-13, 28], [-6, 36]
        ],
        // Asia + Oceanía (simplificado)
        [
            [42, 42], [65, 68], [125, 72], [170, 66], [160, 54], [140, 42], [122, 32], [114, 22],
            [108, 12], [103, 2], [96, 16], [80, 8], [72, 20], [60, 25], [48, 30]
        ],
        // Australia
        [
            [114, -22], [130, -12], [142, -11], [153, -27], [146, -38], [132, -32], [115, -34]
        ]
    ];

    const OFFLINE_PLACES = [
        { name: 'San Salvador, El Salvador', lat: 13.6929, lng: -89.2182 },
        { name: 'San Miguel, El Salvador', lat: 13.4833, lng: -88.1833 },
        { name: 'Santa Ana, El Salvador', lat: 13.9942, lng: -89.5597 },
        { name: 'Sonsonate, El Salvador', lat: 13.7189, lng: -89.7242 },
        { name: 'Usulután, El Salvador', lat: 13.3500, lng: -88.4500 },
        { name: 'Chalatenango, El Salvador', lat: 14.0333, lng: -88.9333 },
        { name: 'La Unión, El Salvador', lat: 13.3369, lng: -87.8439 },
        { name: 'Ciudad de Guatemala', lat: 14.6349, lng: -90.5069 },
        { name: 'Tegucigalpa, Honduras', lat: 14.0723, lng: -87.1921 },
        { name: 'San Pedro Sula, Honduras', lat: 15.5042, lng: -88.0250 },
        { name: 'Managua, Nicaragua', lat: 12.1150, lng: -86.2362 },
        { name: 'San José, Costa Rica', lat: 9.9281, lng: -84.0907 },
        { name: 'Ciudad de Panamá', lat: 8.9824, lng: -79.5199 },
        { name: 'David, Chiriquí, Panamá', lat: 8.4273, lng: -82.4308 },
        { name: 'Ciudad de México', lat: 19.4326, lng: -99.1332 },
        { name: 'Guadalajara, México', lat: 20.6597, lng: -103.3496 },
        { name: 'Bogotá, Colombia', lat: 4.7110, lng: -74.0721 },
        { name: 'Medellín, Colombia', lat: 6.2442, lng: -75.5812 },
        { name: 'Quito, Ecuador', lat: -0.1807, lng: -78.4678 },
        { name: 'Lima, Perú', lat: -12.0464, lng: -77.0428 }
    ];

    function searchPlaces(query) {
        const q = String(query || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (!q) return [];
        return OFFLINE_PLACES.filter(p =>
            p.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q)
        ).slice(0, 5);
    }

    function computeApproxAreaHa(points) {
        if (!Array.isArray(points) || points.length < 3) return 0;
        const R = 6371000;
        const toRad = d => d * Math.PI / 180;
        let area = 0;
        for (let i = 0; i < points.length; i++) {
            const p1 = points[i];
            const p2 = points[(i + 1) % points.length];
            area += toRad(p2.lng - p1.lng) * (2 + Math.sin(toRad(p1.lat)) + Math.sin(toRad(p2.lat)));
        }
        return Math.abs(area * R * R / 2) / 10000;
    }

    function create(containerSelector, opts = {}) {
        const container = typeof containerSelector === 'string'
            ? document.querySelector(containerSelector)
            : containerSelector;
        if (!container) return null;

        const mode = opts.mode === 'point' ? 'point' : 'polygon';
        let centerLat = Number.isFinite(opts.centerLat) ? opts.centerLat : 13.6929;
        let centerLng = Number.isFinite(opts.centerLng) ? opts.centerLng : -89.2182;
        // pxPerDeg controla el nivel de zoom (desde escala continental 4 hasta escala finca 250000)
        let pxPerDeg = Number.isFinite(opts.initialPxPerDeg) ? opts.initialPxPerDeg : 38;
        let points = Array.isArray(opts.initialPoints) ? opts.initialPoints.slice() : [];
        let userGps = opts.userGps || null;

        container.innerHTML = '';
        container.style.position = 'relative';
        container.style.overflow = 'hidden';
        container.style.background = '#071510';

        const canvas = document.createElement('canvas');
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        canvas.style.cursor = 'crosshair';
        canvas.className = 'offline-map-canvas';
        container.appendChild(canvas);

        const badge = document.createElement('div');
        badge.className = 'offline-map-status-badge';
        badge.style.cssText = [
            'position:absolute', 'top:14px', 'right:14px', 'z-index:20',
            'background:rgba(15,23,42,0.86)', 'color:#e2e8f0',
            'border:1px solid rgba(16,185,129,0.45)', 'border-radius:999px',
            'padding:6px 12px', 'font-size:11px', 'font-weight:700',
            'pointer-events:none', 'box-shadow:0 6px 18px rgba(0,0,0,0.28)'
        ].join(';');
        badge.innerHTML = '<i class="bi bi-wifi-off text-warning me-1"></i> Mapa Cartográfico Offline Activo';
        container.appendChild(badge);

        const hint = document.createElement('div');
        hint.style.cssText = [
            'position:absolute', 'top:50px', 'right:14px', 'z-index:20',
            'background:rgba(15,23,42,0.72)', 'color:#94a3b8',
            'border-radius:10px', 'padding:4px 10px', 'font-size:10px', 'pointer-events:none'
        ].join(';');
        hint.textContent = mode === 'polygon'
            ? 'Clic: marcar pin/polígono • Arrastrar: mover mapa • Rueda/+/-: zoom'
            : 'Clic: fijar ubicación • Arrastrar: mover mapa • Rueda/+/-: zoom';
        container.appendChild(hint);

        function resizeCanvas() {
            const rect = container.getBoundingClientRect();
            const w = Math.max(300, Math.round(rect.width || container.clientWidth || 640));
            const h = Math.max(240, Math.round(rect.height || container.clientHeight || 420));
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
        }

        function latLngToXY(lat, lng) {
            const w = canvas.width;
            const h = canvas.height;
            const x = w / 2 + (lng - centerLng) * pxPerDeg;
            const y = h / 2 - (lat - centerLat) * pxPerDeg;
            return { x, y };
        }

        function xyToLatLng(x, y) {
            const w = canvas.width;
            const h = canvas.height;
            const lng = centerLng + (x - w / 2) / pxPerDeg;
            const lat = centerLat - (y - h / 2) / pxPerDeg;
            return {
                lat: Math.max(-85, Math.min(85, lat)),
                lng: Math.max(-180, Math.min(180, lng))
            };
        }

        function chooseGridStep() {
            const targetDeg = 95 / pxPerDeg;
            const steps = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
            for (const s of steps) {
                if (s >= targetDeg) return s;
            }
            return 30;
        }

        function draw() {
            resizeCanvas();
            const ctx = canvas.getContext('2d');
            const w = canvas.width;
            const h = canvas.height;

            // Fondo oceánico oscuro minimalista
            const grad = ctx.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, '#071520');
            grad.addColorStop(1, '#0b1e1b');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);

            // Masas continentales vectoriales
            ctx.fillStyle = '#123127';
            ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
            ctx.lineWidth = 1.4;
            for (const poly of LAND_POLYGONS) {
                ctx.beginPath();
                poly.forEach(([lon, lat], idx) => {
                    const pt = latLngToXY(lat, lon);
                    if (idx === 0) ctx.moveTo(pt.x, pt.y);
                    else ctx.lineTo(pt.x, pt.y);
                });
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }

            // Retícula dinámica de latitud/longitud
            const step = chooseGridStep();
            const tl = xyToLatLng(0, 0);
            const br = xyToLatLng(w, h);
            const startLng = Math.floor(tl.lng / step) * step;
            const endLng = Math.ceil(br.lng / step) * step;
            const startLat = Math.floor(br.lat / step) * step;
            const endLat = Math.ceil(tl.lat / step) * step;

            ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
            ctx.lineWidth = 1;
            ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
            ctx.font = '10px Inter, sans-serif';

            const decimals = step < 0.01 ? 4 : (step < 0.1 ? 2 : (step < 1 ? 1 : 0));

            for (let lng = startLng; lng <= endLng; lng += step) {
                const { x } = latLngToXY(centerLat, lng);
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, h);
                ctx.stroke();
                ctx.fillText(`${lng.toFixed(decimals)}°`, x + 3, 14);
            }
            for (let lat = startLat; lat <= endLat; lat += step) {
                const { y } = latLngToXY(lat, centerLng);
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(w, y);
                ctx.stroke();
                ctx.fillText(`${lat.toFixed(decimals)}°`, 6, y - 3);
            }

            // Ciudades/referencias locales según nivel de zoom
            for (const place of OFFLINE_PLACES) {
                const { x, y } = latLngToXY(place.lat, place.lng);
                if (x < -40 || x > w + 40 || y < -20 || y > h + 20) continue;
                ctx.beginPath();
                ctx.arc(x, y, 3, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(167, 243, 208, 0.75)';
                ctx.fill();
                ctx.font = '11px Inter, sans-serif';
                ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
                ctx.fillText(place.name.split(',')[0], x + 6, y + 3);
            }

            // Polígono o línea de parcela seleccionada
            if (mode === 'polygon' && points.length >= 2) {
                ctx.beginPath();
                points.forEach((pt, idx) => {
                    const pxy = latLngToXY(pt.lat, pt.lng);
                    if (idx === 0) ctx.moveTo(pxy.x, pxy.y);
                    else ctx.lineTo(pxy.x, pxy.y);
                });
                if (points.length >= 3) {
                    ctx.closePath();
                    ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
                    ctx.fill();
                }
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = 2.5;
                ctx.stroke();
            }

            // Marcadores de vértices / punto seleccionado
            points.forEach((pt, idx) => {
                const { x, y } = latLngToXY(pt.lat, pt.lng);
                ctx.beginPath();
                ctx.arc(x, y, idx === 0 ? 7 : 5, 0, Math.PI * 2);
                ctx.fillStyle = idx === 0 ? '#facc15' : '#34d399';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
            });

            // Ubicación GPS del usuario
            if (userGps) {
                const { x, y } = latLngToXY(userGps.lat, userGps.lng);
                ctx.beginPath();
                ctx.arc(x, y, 13, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
                ctx.fill();
                ctx.beginPath();
                ctx.arc(x, y, 6, 0, Math.PI * 2);
                ctx.fillStyle = '#38bdf8';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.font = 'bold 11px Inter, sans-serif';
                ctx.fillStyle = '#7dd3fc';
                ctx.fillText('Mi ubicación', x + 10, y - 8);
            }

            // Escala aproximada inferior izquierda
            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.fillRect(10, h - 32, 195, 22);
            ctx.fillStyle = '#cbd5e1';
            ctx.font = '10px monospace';
            const areaHa = points.length >= 3 ? computeApproxAreaHa(points).toFixed(2) : null;
            const infoTxt = areaHa
                ? `Área est: ${areaHa} ha • ${points.length} vértices`
                : `Centro: ${centerLat.toFixed(3)}, ${centerLng.toFixed(3)}`;
            ctx.fillText(infoTxt, 16, h - 18);
        }

        let isDragging = false;
        let dragMoved = false;
        let lastX = 0;
        let lastY = 0;

        canvas.addEventListener('mousedown', (e) => {
            isDragging = true;
            dragMoved = false;
            lastX = e.clientX;
            lastY = e.clientY;
        });

        window.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            const dx = e.clientX - lastX;
            const dy = e.clientY - lastY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
            lastX = e.clientX;
            lastY = e.clientY;
            centerLng = Math.max(-180, Math.min(180, centerLng - dx / pxPerDeg));
            centerLat = Math.max(-85, Math.min(85, centerLat + dy / pxPerDeg));
            draw();
        });

        window.addEventListener('mouseup', (e) => {
            if (!isDragging) return;
            isDragging = false;
            if (!dragMoved && e.target === canvas) {
                const rect = canvas.getBoundingClientRect();
                const coord = xyToLatLng(e.clientX - rect.left, e.clientY - rect.top);
                if (mode === 'point') {
                    points = [coord];
                } else {
                    points.push(coord);
                }
                draw();
                if (typeof opts.onSelect === 'function') {
                    opts.onSelect(coord, points.slice());
                }
            }
        });

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.35 : 0.74;
            pxPerDeg = Math.max(2.5, Math.min(500000, pxPerDeg * factor));
            draw();
        }, { passive: false });

        canvas.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) {
                isDragging = true;
                dragMoved = false;
                lastX = e.touches[0].clientX;
                lastY = e.touches[0].clientY;
            }
        }, { passive: true });

        canvas.addEventListener('touchmove', (e) => {
            if (!isDragging || e.touches.length !== 1) return;
            const dx = e.touches[0].clientX - lastX;
            const dy = e.touches[0].clientY - lastY;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMoved = true;
            lastX = e.touches[0].clientX;
            lastY = e.touches[0].clientY;
            centerLng = Math.max(-180, Math.min(180, centerLng - dx / pxPerDeg));
            centerLat = Math.max(-85, Math.min(85, centerLat + dy / pxPerDeg));
            draw();
        }, { passive: true });

        canvas.addEventListener('touchend', (e) => {
            if (!isDragging) return;
            isDragging = false;
            if (!dragMoved && e.changedTouches && e.changedTouches[0]) {
                const t = e.changedTouches[0];
                const rect = canvas.getBoundingClientRect();
                const coord = xyToLatLng(t.clientX - rect.left, t.clientY - rect.top);
                if (mode === 'point') points = [coord];
                else points.push(coord);
                draw();
                if (typeof opts.onSelect === 'function') opts.onSelect(coord, points.slice());
            }
        });

        window.addEventListener('resize', draw, { passive: true });
        draw();

        return {
            isOfflineMap: true,
            zoomIn() {
                pxPerDeg = Math.min(500000, pxPerDeg * 1.6);
                draw();
            },
            zoomOut() {
                pxPerDeg = Math.max(2.5, pxPerDeg / 1.6);
                draw();
            },
            flyTo(lat, lng, rangeMeters = 50000) {
                centerLat = Number(lat);
                centerLng = Number(lng);
                if (rangeMeters <= 5000) pxPerDeg = 18000;
                else if (rangeMeters <= 30000) pxPerDeg = 2500;
                else if (rangeMeters <= 250000) pxPerDeg = 120;
                else pxPerDeg = 32;
                draw();
            },
            setPoint(lat, lng) {
                points = [{ lat: Number(lat), lng: Number(lng) }];
                draw();
            },
            setPolygon(coords) {
                points = Array.isArray(coords) ? coords.map(c => ({ lat: Number(c.lat), lng: Number(c.lng) })) : [];
                draw();
            },
            setUserLocation(lat, lng, selectToo = false) {
                userGps = { lat: Number(lat), lng: Number(lng) };
                if (selectToo) {
                    if (mode === 'point') points = [{ ...userGps }];
                    else if (points.length === 0) points = [{ ...userGps }];
                }
                this.flyTo(userGps.lat, userGps.lng, 12000);
                if (selectToo && typeof opts.onSelect === 'function') {
                    opts.onSelect(userGps, points.slice());
                }
            },
            clear() {
                points = [];
                draw();
            },
            getState() {
                return { centerLat, centerLng, pxPerDeg, points: points.slice(), userGps };
            }
        };
    }

    return {
        OFFLINE_PLACES,
        searchPlaces,
        create
    };
}));
