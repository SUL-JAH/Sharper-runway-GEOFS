// ==UserScript==
// @name         GeoFS Runway & Taxiway Sharpener Only
// @author       Sulayman Jahangir
// @namespace    https://github.com
// @version      2.5
// @description  Draws crisp vector runways and taxiways from OSM without altering global terrain
// @match        https://www.geo-fs.com/geofs.php*
// @run-at       document-idle
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @connect      overpass-api.de
// @connect      overpass.private.coffee
// @connect      maps.mail.ru
// ==/UserScript==

(function() {
    'use strict';

    const fetchedAreas = [];
    const drawnWays = new Set();

    const badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.8);color:#0f0;font:11px monospace;padding:4px 8px;border-radius:4px;z-index:999999;pointer-events:none;';
    badge.textContent = 'RwySharpener: Starting...';
    document.body.appendChild(badge);

    function gmRequest(options) {
        if (typeof GM !== 'undefined' && GM.xmlHttpRequest) {
            return GM.xmlHttpRequest(options);
        } else if (typeof GM_xmlhttpRequest !== 'undefined') {
            return GM_xmlhttpRequest(options);
        }
        options.onerror(new Error('GM_xmlhttpRequest unavailable'));
    }

    function initSharpener() {
        const g = window.geofs || (typeof unsafeWindow !== 'undefined' ? unsafeWindow.geofs : null);
        const C = window.Cesium || (typeof unsafeWindow !== 'undefined' ? unsafeWindow.Cesium : null);

        if (!g || !g.api || !g.api.viewer || !C || !g.aircraft || !g.aircraft.instance) {
            setTimeout(initSharpener, 1000);
            return;
        }

        badge.textContent = 'RwySharpener: Scanning airport...';
        const viewer = g.api.viewer;

        setInterval(() => {
            const loc = g.aircraft.instance.llaLocation;
            if (!loc || loc.length < 2) return;

            const lat = loc[0];
            const lon = loc[1];
            const userPos = C.Cartesian3.fromDegrees(lon, lat);

            const alreadyFetched = fetchedAreas.some(pos => C.Cartesian3.distance(userPos, pos) < 12000);
            if (!alreadyFetched) {
                fetchedAreas.push(userPos);
                fetchAirportVectors(viewer, C, lat, lon);
            }
        }, 3000);
    }

    function fetchAirportVectors(viewer, C, lat, lon) {
        badge.textContent = 'RwySharpener: Fetching OSM vectors...';
        const delta = 0.12;
        const bbox = `${lat - delta},${lon - delta},${lat + delta},${lon + delta}`;
        const query = `[out:json][timeout:15];(way["aeroway"="runway"](${bbox});way["aeroway"="taxiway"](${bbox});way["aeroway"="taxilane"](${bbox}););out body;>;out skel qt;`;

        const endpoints = [
            'https://overpass-api.de',
            'https://private.coffee',
            'https://mail.ru'
        ];

        function tryRequest(index) {
            if (index >= endpoints.length) {
                badge.style.color = '#ff5555';
                badge.textContent = 'RwySharpener Error: All OSM servers failed';
                return;
            }

            gmRequest({
                method: 'POST',
                url: endpoints[index],
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                data: 'data=' + encodeURIComponent(query),
                onload: function(res) {
                    if (res.status !== 200) {
                        tryRequest(index + 1);
                        return;
                    }
                    try {
                        const data = JSON.parse(res.responseText);
                        const count = renderAirportVectors(viewer, C, data);
                        badge.style.color = '#0f0';
                        badge.textContent = `RwySharpener: Rendered ${count} ways`;
                        setTimeout(() => { badge.style.display = 'none'; }, 5000);
                    } catch (e) {
                        tryRequest(index + 1);
                    }
                },
                onerror: function() {
                    tryRequest(index + 1);
                }
            });
        }

        tryRequest(0);
    }

    function renderAirportVectors(viewer, C, data) {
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

            const positions = C.Cartesian3.fromDegreesArray(coords);
            const type = el.tags && el.tags.aeroway;

            if (type === 'runway') {
                viewer.entities.add({
                    corridor: {
                        positions: positions,
                        width: parseFloat(el.tags.width) || 45,
                        material: C.Color.fromCssColorString('#1e2126').withAlpha(0.92),
                        classificationType: C.ClassificationType.TERRAIN
                    }
                });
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
                added++;
            } else if (type === 'taxiway' || type === 'taxilane') {
                viewer.entities.add({
                    corridor: {
                        positions: positions,
                        width: parseFloat(el.tags.width) || 18,
                        material: C.Color.fromCssColorString('#2e323a').withAlpha(0.88),
                        classificationType: C.ClassificationType.TERRAIN
                    }
                });
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2,
                        material: C.Color.fromCssColorString('#f5c518').withAlpha(0.95),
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
