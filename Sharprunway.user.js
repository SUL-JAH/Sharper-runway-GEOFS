// ==UserScript==
// @name         GeoFS Runway & Taxiway Sharpener Only
// @author       Sulayman Jahangir
// @namespace    https://github.com
// @version      2.7
// @description  Preserves HD satellite tire marks & numbers while sharpening runway/taxiway lines
// @match        https://www.geo-fs.com/geofs.php*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const fetchedAreas = [];
    const drawnWays = new Set();

    const badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.8);color:#0f0;font:11px monospace;padding:4px 8px;border-radius:4px;z-index:999999;pointer-events:none;';
    badge.textContent = 'RwySharpener: Starting...';
    document.body.appendChild(badge);

    function initSharpener() {
        if (!window.geofs || !geofs.api || !geofs.api.viewer || !window.Cesium || !geofs.aircraft || !geofs.aircraft.instance) {
            setTimeout(initSharpener, 1000);
            return;
        }

        const viewer = geofs.api.viewer;
        // Force HD imagery tiles to load at highest sharpness down the runway
        viewer.scene.globe.maximumScreenSpaceError = 1.2;

        badge.textContent = 'RwySharpener: Connected! Scanning...';

        setInterval(() => {
            const loc = geofs.aircraft.instance.llaLocation;
            if (!loc || loc.length < 2) return;

            const lat = loc[0];
            const lon = loc[1];
            const userPos = Cesium.Cartesian3.fromDegrees(lon, lat);

            const alreadyFetched = fetchedAreas.some(pos => Cesium.Cartesian3.distance(userPos, pos) < 12000);
            if (!alreadyFetched) {
                fetchedAreas.push(userPos);
                fetchAirportVectors(viewer, lat, lon);
            }
        }, 3000);
    }

    function fetchAirportVectors(viewer, lat, lon) {
        badge.textContent = 'RwySharpener: Fetching airport lines...';
        const delta = 0.12;
        const bbox = `${lat - delta},${lon - delta},${lat + delta},${lon + delta}`;
        const query = `[out:json][timeout:15];(way["aeroway"="runway"](${bbox});way["aeroway"="taxiway"](${bbox});way["aeroway"="taxilane"](${bbox}););out body;>;out skel qt;`;

        const endpoints = [
            'https://private.coffee' + encodeURIComponent(query),
            'https://overpass-api.de' + encodeURIComponent(query)
        ];

        function tryFetch(index) {
            if (index >= endpoints.length) {
                badge.style.color = '#ff5555';
                badge.textContent = 'RwySharpener: OSM blocked by CSP';
                return;
            }

            fetch(endpoints[index])
                .then(res => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then(data => {
                    const count = renderAirportVectors(viewer, data);
                    badge.style.color = '#0f0';
                    badge.textContent = `RwySharpener: Sharpened ${count} ways`;
                    setTimeout(() => { badge.style.display = 'none'; }, 5000);
                })
                .catch(() => tryFetch(index + 1));
        }

        tryFetch(0);
    }

    function renderAirportVectors(viewer, data) {
        if (!data || !data.elements) return 0;

        const nodes = {};
        data.elements.forEach(el => {
            if (el.type === 'node') nodes[el.id] = [el.lon, el.lat];
        });

        let added = 0;
        data.elements.forEach(el => {
            if (el.type !== 'way' || !el.nodes || drawnWays.has(el.id)) return;
            drawnWays.add(el.id);

            const coords = [];
            el.nodes.forEach(nodeId => {
                if (nodes[nodeId]) coords.push(...nodes[nodeId]);
            });
            if (coords.length < 4) return;

            const positions = Cesium.Cartesian3.fromDegreesArray(coords);
            const type = el.tags && el.tags.aeroway;

            if (type === 'runway') {
                // Transparent fill with crisp white runway outline so real tire marks & numbers show through
                viewer.entities.add({
                    corridor: {
                        positions: positions,
                        width: parseFloat(el.tags.width) || 45,
                        material: Cesium.Color.TRANSPARENT,
                        outline: true,
                        outlineColor: Cesium.Color.WHITE.withAlpha(0.85),
                        classificationType: Cesium.ClassificationType.TERRAIN
                    }
                });
                // Crisp White Dashed Centerline
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2,
                        material: new Cesium.PolylineDashMaterialProperty({
                            color: Cesium.Color.WHITE.withAlpha(0.85),
                            dashLength: 28.0
                        }),
                        clampToGround: true
                    }
                });
                added++;
            } else if (type === 'taxiway' || type === 'taxilane') {
                // Crisp Yellow Taxiway Centerline only (keeps real HD asphalt & markings visible)
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2,
                        material: Cesium.Color.fromCssColorString('#f5c518').withAlpha(0.9),
                        clampToGround: true
                    }
                });
                added++;
            }
        });
        return added;
    }

    initSharpener();
})();
