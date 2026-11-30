(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AgroDroneMission = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const EARTH_R = 6378137;
    const DEG = Math.PI / 180;

    function toMetersOffset(pt, origin) {
        const dLat = (pt.lat - origin.lat) * DEG;
        const dLng = (pt.lng - origin.lng) * DEG;
        return {
            x: dLng * EARTH_R * Math.cos(origin.lat * DEG),
            y: dLat * EARTH_R
        };
    }

    function toLatLng(xy, origin) {
        return {
            lat: Number((origin.lat + (xy.y / EARTH_R) / DEG).toFixed(6)),
            lng: Number((origin.lng + (xy.x / (EARTH_R * Math.cos(origin.lat * DEG))) / DEG).toFixed(6))
        };
    }

    function distMeters(p1, p2) {
        const dLat = (p2.lat - p1.lat) * DEG;
        const dLng = (p2.lng - p1.lng) * DEG;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(p1.lat * DEG) * Math.cos(p2.lat * DEG) * Math.sin(dLng / 2) ** 2;
        return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    function buildParcelPolygon(crop) {
        if (crop && crop.polygon_area) {
            try {
                const pts = typeof crop.polygon_area === 'string' ? JSON.parse(crop.polygon_area) : crop.polygon_area;
                if (Array.isArray(pts) && pts.length >= 3) {
                    return pts.map(p => ({ lat: Number(p.lat), lng: Number(p.lng) }));
                }
            } catch (e) {}
        }
        const lat = Number(crop?.latitude) || 13.6929;
        const lng = Number(crop?.longitude) || -89.2182;
        // Polígono georreferenciado de ~1.44 hectáreas (120m x 120m) alrededor del punto
        const dLat = 60 / EARTH_R / DEG;
        const dLng = 60 / (EARTH_R * Math.cos(lat * DEG)) / DEG;
        return [
            { lat: Number((lat - dLat).toFixed(6)), lng: Number((lng - dLng).toFixed(6)) },
            { lat: Number((lat - dLat).toFixed(6)), lng: Number((lng + dLng).toFixed(6)) },
            { lat: Number((lat + dLat).toFixed(6)), lng: Number((lng + dLng).toFixed(6)) },
            { lat: Number((lat + dLat).toFixed(6)), lng: Number((lng - dLng).toFixed(6)) }
        ];
    }

    /**
     * Genera waypoints geodésicos en patrón zigzag (boustrophedon) dentro del polígono de la parcela.
     */
    function generateLawnMowerWaypoints(polygon, options = {}) {
        const poly = Array.isArray(polygon) && polygon.length >= 3 ? polygon : buildParcelPolygon(null);
        const altitude = Math.max(3, Number(options.altitude) || 18);
        const speed = Math.max(1, Number(options.speed) || 6.5);
        const overlap = Math.min(92, Math.max(20, Number(options.overlap) || 75));
        const baseSwath = Number(options.baseSwath) || 11;

        const origin = poly[0];
        const ptsM = poly.map(p => toMetersOffset(p, origin));
        const xs = ptsM.map(p => p.x);
        const ys = ptsM.map(p => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);

        // Ancho efectivo entre pasadas según altura y porcentaje de solapamiento
        const swathWidth = Math.max(3, baseSwath * (altitude / 18) * (1 - overlap / 115));
        const waypoints = [];
        let rowIdx = 0;

        for (let y = minY + swathWidth / 2; y <= maxY; y += swathWidth) {
            const intersections = [];
            for (let i = 0; i < ptsM.length; i++) {
                const a = ptsM[i];
                const b = ptsM[(i + 1) % ptsM.length];
                if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
                    const t = (y - a.y) / (b.y - a.y);
                    intersections.push(a.x + t * (b.x - a.x));
                }
            }
            intersections.sort((a, b) => a - b);
            if (intersections.length >= 2) {
                const xStart = intersections[0];
                const xEnd = intersections[intersections.length - 1];
                const pair = rowIdx % 2 === 0 ? [xStart, xEnd] : [xEnd, xStart];
                waypoints.push({ ...toLatLng({ x: pair[0], y }, origin), alt: altitude });
                waypoints.push({ ...toLatLng({ x: pair[1], y }, origin), alt: altitude });
                rowIdx++;
            }
        }

        // Fallback si el polígono fuera muy estrecho respecto al swath
        if (waypoints.length < 2) {
            const midY = (minY + maxY) / 2;
            waypoints.push({ ...toLatLng({ x: minX, y: midY }, origin), alt: altitude });
            waypoints.push({ ...toLatLng({ x: maxX, y: midY }, origin), alt: altitude });
        }

        let totalDistanceM = 0;
        for (let i = 1; i < waypoints.length; i++) {
            totalDistanceM += distMeters(waypoints[i - 1], waypoints[i]);
        }

        // Área Shoelace en m2 -> ha
        let areaM2 = 0;
        for (let i = 0; i < ptsM.length; i++) {
            const p1 = ptsM[i];
            const p2 = ptsM[(i + 1) % ptsM.length];
            areaM2 += (p1.x * p2.y - p2.x * p1.y);
        }
        const areaHa = Math.max(0.05, Math.abs(areaM2) / 20000);
        const estTimeMin = Number(((totalDistanceM / speed) / 60 + 1.2).toFixed(1));
        const batterySwaps = Math.max(1, Math.ceil(estTimeMin / 22));

        return {
            polygon: poly,
            waypoints,
            swathWidthM: Number(swathWidth.toFixed(1)),
            totalDistanceM: Math.round(totalDistanceM),
            areaHa: Number(areaHa.toFixed(2)),
            estTimeMin,
            batterySwaps
        };
    }

    /**
     * Genera archivo oficial QGC WPL 110 compatible con ArduPilot, PX4 y QGroundControl.
     */
    function exportMAVLinkWaypoints(waypoints, options = {}) {
        const alt = Number(options.altitude) || 18;
        const speed = Number(options.speed) || 6.5;
        if (!Array.isArray(waypoints) || waypoints.length === 0) return 'QGC WPL 110\n';

        const home = waypoints[0];
        const lines = ['QGC WPL 110'];
        // Seq 0: Home position
        lines.push(`0\t1\t0\t16\t0\t0\t0\t0\t${home.lat.toFixed(7)}\t${home.lng.toFixed(7)}\t0\t1`);
        // Seq 1: MAV_CMD_NAV_TAKEOFF (22)
        lines.push(`1\t0\t3\t22\t0\t0\t0\t0\t${home.lat.toFixed(7)}\t${home.lng.toFixed(7)}\t${alt.toFixed(2)}\t1`);
        // Seq 2: MAV_CMD_DO_CHANGE_SPEED (178)
        lines.push(`2\t0\t3\t178\t0\t${speed.toFixed(1)}\t-1\t0\t0\t0\t0\t1`);

        let seq = 3;
        for (const wp of waypoints) {
            lines.push(`${seq++}\t0\t3\t16\t0\t0\t0\t0\t${wp.lat.toFixed(7)}\t${wp.lng.toFixed(7)}\t${(wp.alt || alt).toFixed(2)}\t1`);
        }
        // Final: MAV_CMD_NAV_RETURN_TO_LAUNCH (20)
        lines.push(`${seq}\t0\t3\t20\t0\t0\t0\t0\t0\t0\t0\t1`);
        return lines.join('\n') + '\n';
    }

    /**
     * Genera archivo KML estándar compatible con DJI Pilot 2, DJI Agras y Google Earth.
     */
    function exportKML(polygon, waypoints, missionName = 'AgroSmart Drone Mission') {
        const safeName = String(missionName).replace(/[<>&]/g, '');
        const polyCoords = polygon.map(p => `${p.lng},${p.lat},0`).concat([`${polygon[0].lng},${polygon[0].lat},0`]).join(' ');
        const pathCoords = waypoints.map(w => `${w.lng},${w.lat},${w.alt || 18}`).join(' ');

        return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${safeName}</name>
    <Style id="flightPathStyle">
      <LineStyle><color>ff81b910</color><width>3</width></LineStyle>
    </Style>
    <Style id="parcelBoundaryStyle">
      <LineStyle><color>ff00d7ff</color><width>2</width></LineStyle>
      <PolyStyle><color>3310b981</color></PolyStyle>
    </Style>
    <Placemark>
      <name>Perímetro Parcela</name>
      <styleUrl>#parcelBoundaryStyle</styleUrl>
      <Polygon>
        <outerBoundaryIs><LinearRing><coordinates>${polyCoords}</coordinates></LinearRing></outerBoundaryIs>
      </Polygon>
    </Placemark>
    <Placemark>
      <name>Ruta Autónoma AgroDrones</name>
      <styleUrl>#flightPathStyle</styleUrl>
      <LineString>
        <altitudeMode>relativeToGround</altitudeMode>
        <coordinates>${pathCoords}</coordinates>
      </LineString>
    </Placemark>
  </Document>
</kml>\n`;
    }

    return {
        buildParcelPolygon,
        generateLawnMowerWaypoints,
        exportMAVLinkWaypoints,
        exportKML
    };
}));
