// ==UserScript==
// @name         GeoFS Runway & Taxiway Sharpener Only
// @author       Sulayman Jahangir
// @namespace    https://github.com
// @version      2.2
// @description  Draws crisp vector runways and taxiways from OSM without altering global terrain
// @match        https://www.geo-fs.com/geofs.php*
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const fetchedAreas = [];
    const drawnWays = new Set();

    function initSharpener() {
        const g = window.geofs || (typeof unsafeWindow !== 'undefined' ? unsafeWindow.geofs : null);
        const C = window.Cesium || (typeof unsafeWindow !== 'undefined' ? unsafeWindow.Cesium : null);

        if (!g || !g.api || !g.api.viewer || !C || !g.aircraft || !g.aircraft.instance) {
            setTimeout(initSharpener, 1000);
            return;
        }

        const viewer = g.api.viewer;

        setInterval(() => {
            const loc = g.aircraft.instance.llaLocation;
            if (!loc || loc.length < 2) return;

            const lat = loc[0];
            const lon = loc[1];
            const userPos = C.Cartesian3.fromDegrees(lon, lat);

            // Fetch airport surfaces if moved > 12km from last scan
            const alreadyFetched = fetchedAreas.some(pos => C.Cartesian3.distance(userPos, pos) < 12000);
            if (!alreadyFetched) {
                fetchedAreas.push(userPos);
                fetchAirportVectors(viewer, C, lat, lon);
            }
        }, 3000);
    }

    function fetchAirportVectors(viewer, C, lat, lon) {
        const delta = 0.12; // ~13km radius
        const bbox = `${lat - delta},${lon - delta},${lat + delta},${lon + delta}`;
        const query = `[out:json][timeout:15];(way["aeroway"="runway"](${bbox});way["aeroway"="taxiway"](${bbox});way["aeroway"="taxilane"](${bbox}););out body;>;out skel qt;`;

        fetch('https://overpass-api.de', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'data=' + encodeURIComponent(query)
        })
        .then(res => res.json())
        .then(data => renderAirportVectors(viewer, C, data))
        .catch(err => console.warn('[RunwaySharpener] Fetch failed:', err));
    }

    function renderAirportVectors(viewer, C, data) {
        if (!data || !data.elements) return;

        const nodes = {};
        data.elements.forEach(el => {
            if (el.type === 'node') nodes[el.id] = [el.lon, el.lat];
        });

        data.elements.forEach(el => {
            if (el.type !== 'way' || !el.nodes || drawnWays.has(el.id)) return;
            drawnWays.add(el.id);

            const coords = [];
            el.nodes.forEach(nodeId => {
                if (nodes[nodeId]) coords.push(...nodes[nodeId]);
            });
            if (coords.length < 4) return;

            const positions = C.Cartesian3.fromDegreesArray(coords);
            const type = el.tags && el.tags.aeroway;

            if (type === 'runway') {
                // Crisp Dark Asphalt Runway Corridor
                viewer.entities.add({
                    corridor: {
                        positions: positions,
                        width: parseFloat(el.tags.width) || 45,
                        material: C.Color.fromCssColorString('#1e2126').withAlpha(0.92),
                        classificationType: C.ClassificationType.TERRAIN
                    }
                });

                // Sharp White Dashed Centerline
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2.5,
                        material: new C.PolylineDashMaterialProperty({
                            color: C.Color.WHITE.withAlpha(0.95),
                            dashLength: 28.0
                        }),
                        clampToGround: true
                    }
                });
            } else if (type === 'taxiway' || type === 'taxilane') {
                // Crisp Taxiway Corridor
                viewer.entities.add({
                    corridor: {
                        positions: positions,
                        width: parseFloat(el.tags.width) || 18,
                        material: C.Color.fromCssColorString('#2e323a').withAlpha(0.88),
                        classificationType: C.ClassificationType.TERRAIN
                    }
                });

                // Sharp Yellow Taxiway Centerline
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2,
                        material: C.Color.fromCssColorString('#f5c518').withAlpha(0.95),
                        clampToGround: true
                    }
                });
            }
        });
    }

    initSharpener();
})();
