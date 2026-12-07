function init() {
    // Server-side: make filler obvious in the main episode list
    // by prefixing the episode title. This shows on the card itself,
    // not just the tiny "[Filler]" in the tooltip/summary.
    try {
        if (typeof $app !== "undefined" && $app.onAnimeEpisodeCollection) {
            $app.onAnimeEpisodeCollection((e) => {
                try {
                    const ec = e.episodeCollection;
                    if (ec && ec.episodes && ec.episodes.length) {
                        for (let i = 0; i < ec.episodes.length; i++) {
                            const ep = ec.episodes[i];
                            if (!ep) continue;
                            const isFiller = ep.episodeMetadata && ep.episodeMetadata.isFiller;
                            if (isFiller) {
                                if (ep.episodeTitle && ep.episodeTitle.indexOf("[FILLER]") !== 0) {
                                    ep.episodeTitle = "[FILLER] " + ep.episodeTitle;
                                } else if (!ep.episodeTitle) {
                                    ep.episodeTitle = "[FILLER]";
                                }
                            }
                        }
                    }
                } catch (err) {}
                e.next();
            });
        }
    } catch (err) {}

    $ui.register((ctx) => {
        try {
            ctx.toast.info("Filler Badge loaded");
        } catch (err) {}
        try {
            ctx.anime.clearEpisodeCollectionCache();
        } catch (err) {}
        // Yellow = filler, Blue = watched.
        // The ring is an overlay div pinned to the card (inset 0, z-index 50,
        // pointer-events none) so it paints OVER hover content and stretches with the card.

        // All badge styling lives in an injected stylesheet (SeaUtils pattern:
        // onReady + body.append, no awaits on setText/append).
        let badgeCssDone = false;
        let badgeCssOk = false;
        function ensureBadgeCss() {
            if (badgeCssDone) return badgeCssOk;
            badgeCssDone = true;
            try {
                ctx.dom.onReady(async () => {
                    try {
                        const existing = await ctx.dom.queryOne("#filler-badge-css");
                        if (existing) {
                            badgeCssOk = true;
                            return;
                        }
                        const body = await ctx.dom.queryOne("body");
                        if (!body) return;
                        const style = await ctx.dom.createElement("style");
                        style.setAttribute("id", "filler-badge-css");
                        style.setText(
                            '[data-episode-grid-item="true"]{position:relative!important;}' +
                            '[data-episode-grid-item="true"]:hover{z-index:20!important;}' +
                            '[data-episode-grid-item="true"][data-fbb="filler"]{background-color:rgba(250,204,21,0.07)!important;}' +
                            '[data-episode-grid-item="true"][data-fbb="watched"]{background-color:rgba(59,130,246,0.08)!important;}' +
                            '[data-episode-grid-item="true"][data-fbb="filler-watched"]{background-color:rgba(59,130,246,0.08)!important;}' +
                            ".fbb-wash{position:absolute!important;top:0!important;right:0!important;bottom:0!important;width:58%!important;pointer-events:none!important;z-index:5!important;border-radius:0 10px 10px 0!important;}" +
                            ".fbb-wash-filler{background:linear-gradient(to left, rgba(250,204,21,0.32), rgba(250,204,21,0) 75%)!important;}" +
                            ".fbb-wash-watched{background:linear-gradient(to left, rgba(59,130,246,0.32), rgba(59,130,246,0) 75%)!important;}" +
                            ".fbb-pill{position:absolute!important;top:8px!important;right:36px!important;z-index:60!important;background:#facc15!important;color:#111!important;font-size:11px!important;font-weight:800!important;padding:2px 10px!important;border-radius:999px!important;letter-spacing:0.5px!important;pointer-events:none!important;box-shadow:0 2px 8px rgba(0,0,0,0.45)!important;}"
                        );
                        body.append(style);
                        badgeCssOk = true;
                    } catch (err) {}
                });
            } catch (err) {}
            return false;
        }
        try {
            ensureBadgeCss();
        } catch (err) {}
        // Hide Seanime's native brown "Filler" thumbnail badge.
        // Runs in the plugin sandbox (no script injection needed): paintAll
        // queries cards with identifyChildren, then we parse innerHTML locally
        // with LoadDoc and remove exact-text "Filler" leaves (our own pill is
        // "FILLER" uppercase, so it never matches).
        async function removeNativeBadges(cards) {
            // Pure-string parsing (no LoadDoc in the sandbox): find leaf
            // elements whose exact text is "Filler", grab the id assigned by
            // identifyChildren, and remove them. Our pill is "FILLER".
            try {
                const ids = [];
                for (const card of cards) {
                    let html = "";
                    try {
                        html = String(card.innerHTML || "");
                    } catch (err) {
                        continue;
                    }
                    if (html.indexOf("Filler") === -1) continue;
                    const re = /<([a-zA-Z][a-zA-Z0-9]*)(\s[^>]*)?>([^<>]*)<\/\1>/g;
                    let m = null;
                    let guard = 0;
                    while ((m = re.exec(html)) && guard++ < 300) {
                        const attrs = m[2] || "";
                        const text = (m[3] || "").trim();
                        if (text !== "Filler") continue;
                        if (/data-filler-badge/i.test(attrs)) continue;
                        if (/fbb-pill/i.test(attrs)) continue;
                        const idm = /\sid=(?:"([^"]+)"|'([^']+)')/.exec(attrs);
                        if (idm) ids.push(idm[1] || idm[2]);
                    }
                }
                for (const id of ids) {
                    try {
                        ctx.dom.asElement(id).remove();
                    } catch (err) {}
                }
                return ids.length;
            } catch (err) {
                return 0;
            }
        }

        const currentMediaId = ctx.state(0);
        try {
            ctx.screen.onNavigate((e) => {
                if (e.pathname === "/entry" && e.searchParams && e.searchParams.id) {
                    currentMediaId.set(parseInt(e.searchParams.id) || 0);
                } else {
                    currentMediaId.set(0);
                }
            });
            ctx.screen.loadCurrent();
        } catch (err) {}

        // Shows whose animefillerlist mapping is wrong (server-side fuzzy
        // search matched a different anime). Blocklisted: never auto-fetched,
        // stored data is cleared, badges suppressed. Add AniList IDs here.
        // e.g. 207141 = Yani Neko (mapped to Toriko's list).
        const FILLER_BLOCKLIST = new Set([207141]);

        const fillerMapCache = new Map();

        // Cached filler sets per anime. getEpisodeCollection is the slowest
        // call here, so fetch it once per mediaId and share across all cards.
        // Concurrent callers share the same in-flight promise.
        async function getFillerSet(mid) {
            let entry = fillerMapCache.get(mid);
            if (entry && entry.map) return entry.map;
            if (entry && entry.pending) {
                try {
                    await entry.pending;
                } catch (err) {}
                const done = fillerMapCache.get(mid);
                return (done && done.map) || new Map();
            }
            entry = { map: null, pending: null };
            fillerMapCache.set(mid, entry);
            entry.pending = (async () => {
                const map = new Map();
                try {
                    const col = await ctx.anime.getEpisodeCollection(mid);
                    for (const ep of (col.episodes || [])) {
                        if (ep.episodeMetadata && ep.episodeMetadata.isFiller) {
                            map.set(String(ep.episodeNumber), true);
                            if (ep.absoluteEpisodeNumber) map.set(String(ep.absoluteEpisodeNumber), true);
                        }
                    }
                } catch (err) {}
                entry.map = map;
            })();
            try {
                await entry.pending;
            } catch (err) {}
            return entry.map;
        }

        async function ensureBadge(card, state) {
            // state: "filler" | "filler-watched" | "watched" | "none"
            // filler = yellow wash + FILLER pill, watched = blue wash,
            // filler-watched = blue wash + FILLER pill (watched filler).
            // Positioning via setCssText (proven pattern, commas OK there);
            // stylesheet classes are a bonus, not required.
            try {
                // If card already in the wanted state and badges exist, do nothing
                // (prevents the FILLER x4 stacking from repaints).
                try {
                    const attrs0 = await card.getAttributes();
                    if (attrs0 && attrs0["data-fbb"] === state) {
                        const hasWash = await card.queryOne('[data-filler-badge="wash-filler"],[data-filler-badge="wash-watched"],[data-filler-badge="wash-filler-watched"]');
                        if (state === "none") {
                            if (!hasWash) return;
                        } else if (hasWash) {
                            if (state === "watched") return;
                            const hasPill = await card.queryOne('[data-filler-badge="pill"]');
                            if (hasPill) return;
                        }
                    }
                } catch (err) {}
                // Remove ALL previous badge / wash / old ring leftovers
                for (let i = 0; i < 6; i++) {
                    let stale = null;
                    try {
                        stale = await card.queryOne('[data-filler-badge],[data-filler-badge-ring]');
                    } catch (err) {}
                    if (!stale) break;
                    try {
                        stale.remove();
                    } catch (err) {
                        break;
                    }
                }
                try {
                    await card.removeStyle("border");
                } catch (err) {}
                try {
                    await card.removeStyle("outline");
                } catch (err) {}
                try {
                    await card.removeStyle("outlineOffset");
                } catch (err) {}
                try {
                    await card.removeStyle("boxShadow");
                } catch (err) {}
                try {
                    await card.removeStyle("backgroundColor");
                } catch (err) {}
                if (state === "none") {
                    try {
                        await card.removeAttribute("data-fbb");
                    } catch (err) {}
                    return;
                }
                try {
                    await card.setAttribute("data-fbb", state);
                } catch (err) {}
                try {
                    card.setCssText("position:relative;");
                } catch (err) {}
                const wash = await ctx.dom.createElement("div");
                const isFW = state === "filler-watched";
                const isF = state === "filler";
                wash.setAttribute("data-filler-badge", isF ? "wash-filler" : isFW ? "wash-filler-watched" : "wash-watched");
                wash.setAttribute("class", isF ? "fbb-wash fbb-wash-filler" : "fbb-wash fbb-wash-watched");
                wash.setCssText(
                    "position:absolute;top:0;right:0;bottom:0;width:58%;pointer-events:none;z-index:5;border-radius:0 10px 10px 0;" +
                    (isF
                        ? "background:linear-gradient(to left, rgba(250,204,21,0.32), rgba(250,204,21,0) 75%);"
                        : "background:linear-gradient(to left, rgba(59,130,246,0.32), rgba(59,130,246,0) 75%);")
                );
                card.append(wash);
                if (isF || isFW) {
                    const pill = await ctx.dom.createElement("div");
                    pill.setAttribute("data-filler-badge", "pill");
                    pill.setAttribute("class", "fbb-pill");
                    pill.setCssText("position:absolute;top:8px;right:36px;z-index:60;background:#facc15;color:#111;font-size:11px;font-weight:800;padding:2px 10px;border-radius:999px;letter-spacing:0.5px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,0.45);");
                    pill.setText("FILLER");
                    card.append(pill);
                }
            } catch (err) {}
        }

        // pre: optional { attrs, fillerSet, htmlFallback } to reuse the batch
        // work paintAll already did (avoids re-fetching attributes/collection).
        async function paintCard(card, pre) {
            try {
                const attrs = (pre && pre.attrs) || await card.getAttributes();
                const mid = parseInt(attrs["data-media-id"] || "") || currentMediaId.get() || 0;
                const epNoStr = attrs["data-episode-number"] || attrs["data-progress-number"] || "";
                const epNo = parseInt(epNoStr) || 0;
                if (!mid || !epNo) return;
                const blocked = FILLER_BLOCKLIST.has(mid);
                if (blocked) {
                    try {
                        ctx.fillerManager.removeFillerData(mid);
                    } catch (err) {}
                }
                // Filler must show anytime (watched or not). Check 3 sources:
                // 1) fillerManager (fast, may be empty until hydrated)
                // 2) episodeCollection.episodeMetadata.isFiller (authoritative)
                // 3) card HTML containing "[Filler]" (the tiny mark)
                let isFiller = false;
                if (!blocked) {
                    try {
                        isFiller = ctx.fillerManager.isEpisodeFiller(mid, epNo);
                    } catch (err) {}
                }
                if (!isFiller && !blocked) {
                    const set = (pre && pre.fillerSet) || await getFillerSet(mid);
                    if (set) isFiller = set.has(String(epNo));
                }
                if (!isFiller && !blocked && (!pre || pre.htmlFallback !== false)) {
                    try {
                        const html = String(card.innerHTML || "").toLowerCase();
                        if (html.indexOf("[filler]") !== -1) isFiller = true;
                    } catch (err) {}
                }
                // Watched filler keeps FILLER pill but turns blue.
                const isWatched = String(attrs["data-is-watched"] || "").toLowerCase() === "true";
                const want = isFiller && isWatched ? "filler-watched" : isFiller ? "filler" : isWatched ? "watched" : "none";
                // Card itself: no border/outline/ring (those clipped and looked sharp).
                // Just a subtle tint; the badge carries the signal.
                try {
                    await card.removeStyle("border");
                } catch (err) {}
                try {
                    await card.removeStyle("outline");
                } catch (err) {}
                try {
                    await card.removeStyle("outlineOffset");
                } catch (err) {}
                try {
                    await card.removeStyle("boxShadow");
                } catch (err) {}
                // Tint is handled by the data-fbb stylesheet rule (no setStyle).
                await ensureBadge(card, want);
                return want;
            } catch (err) {
                return "error";
            }
        }

        let diagDone = false;
        let paintRunning = false;
        let paintQueued = false;
        // full=true: heavy query (innerHTML+ids) + HTML fallback + native
        // removal. full=false: light query, no innerHTML — just re-checks
        // watched/filler state and repaints changed cards only.
        async function paintAll(full) {
            if (paintRunning) {
                paintQueued = true;
                return;
            }
            paintRunning = true;
            try {
                const cards = await ctx.dom.query('[data-episode-grid-item="true"]', full ? { withInnerHTML: true, identifyChildren: true } : {});
                if (!cards.length) return;
                // 1) attributes for all cards in parallel (was N sequential roundtrips)
                const items = await Promise.all(cards.map(async (card) => {
                    try {
                        return { card, attrs: await card.getAttributes() };
                    } catch (err) {
                        return { card, attrs: {} };
                    }
                }));
                // 2) one filler-set fetch per anime, in parallel (cached after first)
                const midSeen = {};
                for (const it of items) {
                    const m = parseInt(it.attrs["data-media-id"] || "") || currentMediaId.get() || 0;
                    const epNoStr = it.attrs["data-episode-number"] || it.attrs["data-progress-number"] || "";
                    it.mid = m;
                    it.epNo = parseInt(epNoStr) || 0;
                    if (m) midSeen[m] = true;
                }
                const midList = Object.keys(midSeen);
                const sets = {};
                await Promise.all(midList.map(async (m) => {
                    sets[m] = await getFillerSet(parseInt(m));
                }));
                // 3) compute wants; repaint only cards whose state changed
                let f = 0;
                let w = 0;
                const jobs = [];
                for (const it of items) {
                    if (!it.mid || !it.epNo) continue;
                    const blocked = FILLER_BLOCKLIST.has(it.mid);
                    let isFiller = false;
                    if (!blocked) {
                        try {
                            isFiller = ctx.fillerManager.isEpisodeFiller(it.mid, it.epNo);
                        } catch (err) {}
                    }
                    if (!isFiller && !blocked && sets[it.mid]) isFiller = sets[it.mid].has(String(it.epNo));
                    if (!isFiller && !blocked && full) {
                        try {
                            const html = String(it.card.innerHTML || "").toLowerCase();
                            if (html.indexOf("[filler]") !== -1) isFiller = true;
                        } catch (err) {}
                    }
                    const isWatched = String(it.attrs["data-is-watched"] || "").toLowerCase() === "true";
                    const want = isFiller && isWatched ? "filler-watched" : isFiller ? "filler" : isWatched ? "watched" : "none";
                    if (want === "filler" || want === "filler-watched") f++;
                    if (want === "watched" || want === "filler-watched") w++;
                    if (it.attrs["data-fbb"] === want) continue;
                    jobs.push(paintCard(it.card, { attrs: it.attrs, fillerSet: sets[it.mid], htmlFallback: false }));
                }
                await Promise.all(jobs);
                let nativeRm = 0;
                if (full) {
                    try {
                        nativeRm = await removeNativeBadges(cards);
                    } catch (err) {}
                }
                if (!diagDone && cards.length > 0) {
                    diagDone = true;
                    try {
                        ensureBadgeCss();
                        const cssEl = await ctx.dom.queryOne("#filler-badge-css");
                        ctx.toast.info("Filler Badge: " + cards.length + " cards, " + f + " filler, " + w + " watched, css " + (cssEl ? "ok" : "FAIL") + ", rm " + nativeRm + " native");
                    } catch (err) {}
                }
            } catch (err) {}
            paintRunning = false;
            if (paintQueued) {
                paintQueued = false;
                paintAll(false);
            }
        }

        try {
            ctx.dom.observe('[data-episode-grid-item="true"]', async (cards) => {
                for (const card of cards) {
                    await paintCard(card);
                }
                try {
                    await removeNativeBadges(cards);
                } catch (err) {}
            }, { withInnerHTML: true, identifyChildren: true });
        } catch (err) {}

        // Auto-fetch filler data on entry open so new shows don't need the
        // manual Metadata -> Fetch filler info step. Fires once per anime per
        // session, only when the filler DB is empty for it. Afterwards the
        // cached set is rebuilt and the page repaints with badges.
        // Costs ~1 AniList request per NEW anime (server-side GetAnime only
        // when the anime isn't in your collection). Set false to disable.
        const AUTO_FETCH_FILLER = true;
        const autoFetchTried = new Set();
        const SEANIME_SERVER = "http://127.0.0.1:43211"; // must match server.port in config.toml
        async function autoFetchFiller(mid) {
            if (!AUTO_FETCH_FILLER) return;
            if (!mid || autoFetchTried.has(mid) || FILLER_BLOCKLIST.has(mid)) return;
            try {
                const existing = ctx.fillerManager.getFillerEpisodes(mid);
                if (existing && existing.length) return;
            } catch (err) {}
            autoFetchTried.add(mid);
            try {
                await ctx.fetch(SEANIME_SERVER + "/api/v1/metadata-provider/filler", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mediaId: mid }),
                });
            } catch (err) {
                return;
            }
            try {
                fillerMapCache.delete(mid);
                await getFillerSet(mid);
            } catch (err) {}
            try {
                paintAll(true);
            } catch (err) {}
        }

        try {
            ctx.effect(() => {
                const mid = currentMediaId.get();
                if (mid) autoFetchFiller(mid);
                paintAll(true);
            }, [currentMediaId]);
        } catch (err) {}

        // Light interval: no innerHTML, repaints only state-changed cards
        // (catches newly watched episodes). Heavy work happens on navigate.
        try {
            ctx.setInterval(() => {
                paintAll(false);
            }, 4000);
        } catch (err) {}

        // Paint immediately in case we're already on an entry page.
        try {
            paintAll(true);
        } catch (err) {}

        // NOTE: custom entry tabs ("Canon Only" / "Fillers") removed 2026-10-09:
        // registerEntryEpisodeTab callbacks can't cross the Go plugin bridge
        // (startup exception: json: unsupported type: func(...)). Badges +
        // title prefixes carry the feature; tabs can return once the correct
        // signature is confirmed.
    });
}
