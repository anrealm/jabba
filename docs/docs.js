const repo = "https://github.com/anrealm/jabba"
const $ = (q) => document.querySelector(q)
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
let page = "home",
  scenario = 0
const icons = {
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  up: '<path d="M6 18 18 6M6 6h12v12"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4c0-1-1-1-2-1H5q-2 0-2 2v10q0 2 2 2h.5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  cross: '<path d="m6 6 12 12M6 18 18 6"/>',
  menu: '<path d="M3 7h18M3 12h18M3 17h18"/>',
  git: '<path stroke="none" fill="currentColor" d="M12 .7a11.5 11.5 0 0 0-3.63 22.42c.58.1.79-.25.79-.55v-2.14c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.25.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.64 1.58.24 2.75.12 3.04.74.81 1.19 1.84 1.19 3.09 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.14c0 .31.2.66.79.55A11.5 11.5 0 0 0 12 .7Z"/>',
}
const icon = (key, s = 18) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key]}</svg>`
function href(pg, id = "", language = lang) {
  const query = new URLSearchParams()
  if (language) query.set("lang", folders[language])
  if (pg === "mix") {
    query.set("node", nativeLang() === "Rust" ? "rust" : "cpp")
    query.set("os", platform === "macOS" ? "mac" : "linux")
  }
  return "#/" + pg + (id ? "/" + id : "") + (query.size ? "?" + query : "")
}
function remember(id) {
  history.replaceState(null, "", href(page, id))
}
function fragment() {
  const [path, params] = location.hash.slice(1).split("?")
  return [path.split("/"), new URLSearchParams(params)]
}
const nav = (pg, label, id = "") =>
  `<a href="${href(pg, id)}" class="${page === pg && !id ? "active" : ""}">${label}</a>`
const brand = () =>
  `<a class="brand" href="${href("home")}"><span class="mascot" aria-hidden="true"></span>Jabba</a>`
const systemColor = matchMedia("(prefers-color-scheme: dark)")
const palettes = ["system", "light", "dark"]
let theme = "system"
try {
  const pref = localStorage.getItem("jabba-docs-theme")
  if (palettes.includes(pref)) theme = pref
} catch {}
const swatches = {
  system: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8"/>',
  light:
    '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5m0-15.6-1.5 1.5M5.7 18.3l-1.5 1.5"/>',
  dark: '<path d="M20.5 14.5A9 9 0 0 1 9.5 3.4a9 9 0 1 0 11 11.1Z"/>',
}
Object.assign(icons, swatches)
function applyTheme() {
  const tone = theme === "system" ? (systemColor.matches ? "dark" : "light") : theme
  document.documentElement.dataset.tone = tone
  const slot = $(".appearance")
  if (slot) {
    slot.querySelector("span").innerHTML = icon(theme, 19)
    slot.title = "Appearance · " + theme
    slot.querySelector("select").value = theme
  }
}
function appearance() {
  return `<label class="icon appearance" title="Appearance · ${theme}"><span>${icon(theme, 19)}</span><select aria-label="Appearance">${palettes.map((mode, i) => `<option value="${mode}" ${theme === mode ? "selected" : ""}>${["System", "Light", "Dark"][i]}</option>`).join("")}</select></label>`
}
systemColor.addEventListener("change", applyTheme)
document.addEventListener("change", (e) => {
  if (!e.target.matches(".appearance select")) return
  theme = e.target.value
  try {
    localStorage.setItem("jabba-docs-theme", theme)
  } catch {}
  applyTheme()
})
applyTheme()
let nativeChoice = null,
  platform = /Mac/.test(navigator.platform) ? "macOS" : "Linux"
const nativeLang = () => nativeChoice || (lang === 2 ? "C++" : "Rust")
function choice(values, kind, active, label) {
  return `<div class="chooser"><span>${label}</span><div class="selector" role="group" aria-label="${label}">${values.map((v) => `<button data-${kind}="${v}" aria-pressed="${active === v}">${v}</button>`).join("")}</div></div>`
}
function recipe() {
  const provider = nativeLang(),
    rust = provider === "Rust",
    mac = platform === "macOS"
  const path = (rust ? "target/release/" : "") + "libratings." + (mac ? "dylib" : "so")
  const compile = rust
    ? "cargo build --release"
    : `clang++ -std=c++20 -pthread ${mac ? "-dynamiclib" : "-shared -fPIC"} \\
  -Ijabba/cpp/include native.cpp -o ${path}`
  return `<section class="mixDemo">
 <div class="choosebar">${choice(["Rust", "C++"], "provider", provider, "Rating node")}${choice(["macOS", "Linux"], "platform", platform, "Build on")}</div>
 <figure class="walk"><div><small>Python</small><b>votes</b><code>[5, 5, 4, 5, 5]</code></div>${icon("arrow", 18)}<div class="middle"><small>${provider}</small><b>rating</b><code>4.8</code></div>${icon("arrow", 18)}<div><small>Python</small><b>card</b><code>Moon Atlas · 4.8</code></div></figure>
 <p>The Python host sends only the votes to ${provider}. The node returns a number. The book title stays in Python.</p>
 <h2 id="prepare">Prepare a directory</h2>
 <p>Start in an empty directory on ${platform} with Git, a Python 3.12+ virtual environment and ${rust ? "Rust 1.75+ with Cargo" : "Clang 16+ with C++20 support"}. Use the same Jabba checkout for both languages.</p>
 ${code("git clone --depth 1 https://github.com/anrealm/jabba.git\npython -m pip install ./jabba/python", "Terminal", true)}
 <h2 id="export">Export the ${provider} node</h2>
 <p>${rust ? "Use Rust 1.75+ with Cargo. Create the source directory in your working folder." : "Use Clang 16+ with C++20 support."}</p>
 ${rust ? code("mkdir -p src", "Terminal", true) : ""}
 <p>Keep the calculation in <code>mean</code>. Expose a factory called <code>rating_node</code> so the Python host can create a Jabba node from a shared library. ${rust ? "Save <code>Cargo.toml</code> next to the cloned folder and <code>lib.rs</code> inside <code>src</code>. The <code>ffi</code> feature enables the bridge and <code>cdylib</code> produces a shared library." : "Save <code>native.cpp</code> next to the cloned folder. The factory uses C linkage so Python can find it by name."}</p>
 ${rust ? code(files["Cargo.toml"], "Cargo.toml", true) + code(files["src/lib.rs"], "src/lib.rs") : code(files["native.cpp"], "native.cpp")}
 <p>Build the library. You should get <code>${path}</code>.</p>
 ${code(compile, "Terminal", true)}
 <h2 id="attach">Connect it to Python</h2>
 <p>Save <code>catalog.py</code> in the same directory. This file works with either library. <code>ffi.load</code> calls the factory once. <code>ffi.foreign</code> places that instance in the graph and gives it the output of <code>votes</code>.</p>
 <p>Use <code>GraphSpec</code> here. It accepts foreign nodes and connects inputs by name. The parameter <code>rating</code> in <code>card</code> receives the native result.</p>
 ${code(files["catalog.py"], "catalog.py")}
 <h2 id="try">Run both cases</h2>
 ${code(`python catalog.py ${path}`, "Terminal", true)}
 ${code("Moon Atlas · 4.8\nrating ok\nMoon Atlas\nrating failed", "Expected output", true)}
 <p>Five votes produce an average of 4.8. An empty list makes <code>mean</code> report an error. The host records the failed node, supplies <code>None</code> and still builds a card.</p>
 <div class="note"><strong>Try switching implementations.</strong> Select <a href="${href("mix", "export")}" data-swap>${rust ? "C++" : "Rust"}</a>, build its library and change only the path passed to <code>catalog.py</code>. Both factories implement the same input and output types.</div>
 </section>`
}
function mix() {
  return docs(
    `<div class="eyebrow">Integrations</div><h1>Mix languages</h1>
 <p class="lead">Keep the book service in Python. Reuse a rating function written in Rust or C++ inside the same process.</p>
 <div id="recipe">${recipe()}</div>
 <h2 id="boundary">What crosses the boundary?</h2>
 <p>Jabba’s C ABI is a common binary interface. The host calls an exported factory and checks the node’s version and types. Each call passes only the values wired to that node. No HTTP server is involved.</p>
 <div class="tablebox"><table><thead><tr><th>Value</th><th>Python</th><th>Rust</th><th>C++</th></tr></thead><tbody>
 <tr><th>Votes</th><td>list</td><td>Vec&lt;f64&gt;</td><td>std::vector&lt;double&gt;</td></tr>
 <tr><th>Rating</th><td>float</td><td>f64</td><td>double</td></tr>
 <tr><th>Text</th><td>str</td><td>String</td><td>std::string</td></tr>
 </tbody></table></div>
 <p>This example copies the Python list into a numeric buffer. For larger inputs, a writable, aligned, contiguous <code>array("d")</code> can skip this Python-side copy. The Rust and C++ export wrappers still copy the incoming data into native storage, even with their <code>Array</code> types.</p>
 <h2 id="hosts">Which languages work together?</h2>
 <p>A host owns the graph, schedules work and records results. A node library exports individual operations. You can load Rust and C++ nodes into the same graph.</p>
 <div class="tablebox"><table><thead><tr><th>Graph host</th><th>Python node</th><th>Rust node</th><th>C++ node</th></tr></thead><tbody>
 <tr><th>Python</th><td>Native</td><td>C ABI</td><td>C ABI</td></tr>
 <tr><th>Rust</th><td>Unsupported</td><td>Native or C ABI</td><td>C ABI</td></tr>
 <tr><th>C++</th><td>Unsupported</td><td>C ABI</td><td>Native or C ABI</td></tr></tbody></table></div>
 <p>Python hosts use <code>ffi.load</code>. Rust and C++ hosts can link the factory directly. Choose the node language independently of the host and reuse the compiled library on compatible systems.</p>
 <h2 id="debug">If something fails</h2>
 <dl><dt>Library won’t load</dt><dd>Check the path, architecture and operating system. Rebuild the library for the Python process that will load it.</dd>
 <dt>Factory not found</dt><dd>Match the exported symbol <code>rating_node</code> to the second argument of <code>ffi.load</code>. The graph is called <code>book</code>. The node inside it is called <code>rating</code>.</dd>
 <dt>type_mismatch</dt><dd>Check the number and order of entries in <code>deps</code>. This factory accepts one numeric array. Conversion of actual Python values happens when the node runs.</dd></dl>
 <p><a href="${repo}/blob/master/docs/interop.md">Native host examples ${icon("up", 14)}</a> &nbsp; · &nbsp; <a href="${repo}/blob/master/spec/ffi.md">C ABI specification ${icon("up", 14)}</a></p>
 <div class="actionrow">${cta("Timeouts and records", "execution")}</div>`,
    [
      ["prepare", "Set up"],
      ["export", "Export a node"],
      ["attach", "Connect to Python"],
      ["try", "Run it"],
      ["boundary", "Data types"],
      ["hosts", "Language support"],
      ["debug", "Troubleshooting"],
    ],
  )
}
function execution() {
  const nodeTime = [
    '@node(optional=True, default="", timeout=0.05)',
    " .optional()\n .default(String::new())\n .timeout(std::time::Duration::from_millis(50))",
    " .optional()\n .default_value(string{})\n .timeout(std::chrono::milliseconds(50))",
  ][lang]
  const limit = [
    'result = await catalog.run("moon", timeout=0.2)',
    `let options = jabba::RunOptions::default()
    .deadline(std::time::Duration::from_millis(200));
let result = catalog.run_with("moon".into(), options).await?;`,
    `jabba::RunOptions options;
options.deadline = std::chrono::milliseconds(200);
auto result = co_await catalog.run("moon", executor, options);`,
  ][lang]
  const record = [
    "result.stat.to_record()",
    "result.stat.to_record()",
    "result.stat->to_record().dump()",
  ][lang]
  return docs(
    `<div class="eyebrow">Execution</div><h1>Timeouts and records</h1>
 <p class="lead">Give the rating lookup 50 ms and the entire book request 200 ms. Each limit has a different outcome.</p>${tabs()}
 <h2 id="node-time">Limit one node</h2>
 <p>In <a href="${href("guide", "write")}">the first graph</a>, ${lang ? "add a timeout alongside the existing optional settings on the rating node" : "replace the decorator on <code>rating</code>"}. The timer starts when that node starts. The local lookup normally finishes immediately. The runnable example below simulates a stalled lookup.</p>
 ${code(nodeTime, "Rating node · excerpt")}
 <p>If the lookup is still pending at 50 ms, Jabba requests cancellation and supplies the empty string without waiting for cleanup. The card can still display the title. Remove the optional policy and the same timeout fails the request.</p>
 <h2 id="deadline">Limit the whole request</h2>
 <p>Set the graph deadline at the call site. ${lang === 2 ? "In a coroutine, supply your service’s executor." : "This excerpt runs inside an async function."}</p>
 ${code(limit, "Async handler · excerpt")}
 <p>At the deadline, Jabba cancels work still running and reports a graph timeout. An optional fallback cannot extend that deadline. Cleanup can take up to 50 ms more before Jabba stops waiting. Blocking work can delay cancellation.</p>
 <h2 id="record">Read the run record</h2>
 <p>On success, convert the <code>RequestStat</code> to a record with <code>${record}</code>. Inspect <code>nodes.rating</code> even when the overall status is <code>ok</code>. The last row shows a shorter request deadline that expires while the lookup is pending.</p>
 <div class="tablebox"><table><thead><tr><th>Outcome</th><th>Graph</th><th>Rating</th><th>Error kind</th></tr></thead><tbody>
 <tr><th>Rating available</th><td>ok</td><td>ok</td><td>null</td></tr>
 <tr><th>No rating</th><td>ok</td><td>failed</td><td>failed</td></tr>
 <tr><th>Node timeout</th><td>ok</td><td>timeout</td><td>timeout</td></tr>
 <tr><th>Graph deadline</th><td>timeout</td><td>timeout</td><td>deadline</td></tr>
 </tbody></table></div>
 <p>Use <code>request_id</code> to match the record to a request. Compare each node’s <code>duration_ms</code> to the whole run. Concurrent node durations can overlap, so their sum can exceed the total.</p>
 <h2 id="compare">Run both limits</h2>
 <p>Use the <a href="${href("guide", "install")}">${langs[lang]} tutorial setup</a>. Save this file as <code>${["limits.py", "src/bin/limits.rs", "limits.cpp"][lang]}</code> ${lang === 1 ? "inside <code>book_demo</code>. Create <code>src/bin</code> first." : "next to the cloned Jabba directory."}</p>
 ${lang === 1 ? code("mkdir -p src/bin", "Terminal", true) : ""}
 <p>To isolate the timing, this graph returns the optional rating directly. That makes its default mandatory. The lookup stays pending until Jabba cancels it. Only the graph deadline changes between runs.</p>
 ${code(files[["limits.py", "limits.rs", "limits.cpp"][lang]], ["limits.py", "src/bin/limits.rs", "limits.cpp"][lang])}
 ${code(["python limits.py", "cargo run --quiet --bin limits", "clang++ -std=c++20 -pthread -Ijabba/cpp/include limits.cpp -o limits\n./limits"][lang], "Terminal", true)}
 ${code("ok timeout timeout\ntimeout timeout deadline", "Graph · rating · error kind", true)}
 <p>With a 200 ms deadline, the node hits its 50 ms timeout first and the graph returns the empty string. With a 10 ms deadline, the whole graph times out before a fallback can be used.${lang === 0 ? " Python may also log a warning while the cancelled task is finishing." : ""}</p>
 <h2 id="cancel">Caller cancellation</h2>
 <p>If the caller cancels a run, Jabba requests cancellation of its active nodes and emits no request record. Cancellation is cooperative. A node that ignores it can keep working in the background.</p>
 <p><a href="${repo}/blob/master/docs/cancellation.md">Cancellation by language ${icon("up", 14)}</a> &nbsp; · &nbsp; <a href="${repo}/blob/master/spec/record.schema.json">Record schema ${icon("up", 14)}</a></p>`,
    [
      ["node-time", "Node timeout"],
      ["deadline", "Graph deadline"],
      ["record", "Run record"],
      ["compare", "Run both limits"],
      ["cancel", "Cancellation"],
    ],
  )
}
document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-provider],[data-platform],[data-swap]")
  if (!target) return
  const active = target.matches(":focus-visible")
  const y = target.getBoundingClientRect().top
  if (target.dataset.provider) nativeChoice = target.dataset.provider
  if (target.dataset.platform) platform = target.dataset.platform
  if (target.hasAttribute("data-swap")) {
    e.preventDefault()
    nativeChoice = nativeLang() === "Rust" ? "C++" : "Rust"
  }
  const jumping = target.hasAttribute("data-swap")
  remember(jumping ? "export" : "")
  $("#recipe").innerHTML = recipe()
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    const [, pg, id] = a.hash.split("?")[0].split("/")
    if (pg === "mix") a.href = href(pg, id)
  })
  if (target.hasAttribute("data-swap")) {
    $("#export").scrollIntoView()
    return
  }
  const btn = $(
    "#recipe [data-" + (target.dataset.provider ? "provider" : "platform") + "][aria-pressed=true]",
  )
  scrollBy(0, btn.getBoundingClientRect().top - y)
  if (active) btn.focus({ preventScroll: true })
})

function header() {
  return `<header><div class="wrap bar">${brand()}<nav class="links">${nav("home", "Overview")}${nav("guide", "Tutorial")}${nav("web", "Integrations")}${nav("mix", "Mix languages")}${nav("api", "Reference")}</nav><div class="right"><button class="search" data-find aria-label="Search documentation">${icon("search", 17)}<span>Search docs</span><kbd>⌘ K</kbd></button>${appearance()}<a class="icon" aria-label="Jabba on GitHub" href="${repo}">${icon("git", 21)}</a><button class="menu icon" data-find aria-label="Browse pages">${icon("menu", 22)}</button></div></div></header>`
}
function hilite(code) {
  const re =
    /(#[^\n]*|"[^"\n]*"|'[^'\n]*'|@\w+|\b(?:async|def|from|import|return|await|if|None|True|False|auto|using|const|co_return|throw|let|mut|fn|use|match|move|int|co_await)\b|\b\d+(?:\.\d+)?\b|\b\w+(?=\())/g
  return esc(code).replace(
    re,
    (s) =>
      `<i class="${s[0] === "#" ? "comment" : /^["']/.test(s) ? "str" : /^\d/.test(s) ? "num" : /^(async|def|from|import|return|await|if|None|True|False|auto|using|const|co_return|throw|let|mut|fn|use|match|move|int|co_await)$/.test(s) ? "kw" : "fn"}">${s}</i>`,
  )
}
function code(src, title = "book.py", shell = false) {
  return `<div class="code ${shell ? "terminal" : ""}"><div class="filetop"><span>${title}</span><button aria-label="Copy ${title}" class="copy" data-copy>${icon("copy", 16)} Copy</button></div><pre tabindex="0"><code>${shell ? esc(src) : hilite(src)}</code></pre></div>`
}
const cta = (label = "Build your first graph", pg = "guide", id = "") =>
  `<a class="action" href="${href(pg, id)}">${label} ${icon("arrow")}</a>`
const link = (pg, label, id = "") =>
  `<a class="textlink" href="${href(pg, id)}">${label} ${icon("arrow", 17)}</a>`
function graphDrawing(run) {
  const wire = (path, state) =>
    `<path d="${path}" class="edge" ${state === "skipped" ? 'stroke-dasharray="4 7"' : ""}/><path d="${path}" class="edge flight" style="${state === "skipped" || state === "failed" ? "display:none" : state === "timeout" ? "stroke:var(--warn)" : ""}" />`
  function node(cx, cy, name, status, label) {
    const color = {
        ok: "var(--pos)",
        failed: "var(--neg)",
        skipped: "var(--muted)",
        timeout: "var(--warn)",
        input: "var(--link)",
      }[status],
      input = status === "input"
    return `<g transform="translate(${cx},${cy})"><rect x="-58" y="${input ? -25 : -30}" width="116" height="${input ? 50 : 60}" rx="${input ? 25 : 12}" class="nodebox" style="${input ? "fill:var(--soft);stroke:none" : status === "skipped" ? "stroke-dasharray:5 4" : status !== "ok" ? "stroke:" + color : ""}"/>
   <circle cx="${name === "request" ? -41 : -37}" cy="${input ? 0 : -9}" r="4.3" fill="${color}"/>
   <text x="8" y="${input ? 5 : -4}" text-anchor="middle" style="${status === "skipped" ? "fill:var(--muted)" : ""}">${name}</text>
   ${input ? "" : `<text class="policy" y="17" text-anchor="middle">${name === "rating" ? "optional" : "required"}</text>`}
   <text class="tiny" text-anchor="middle" y="49" style="${!["ok", "input"].includes(status) ? "fill:" + color : ""}">${label}</text></g>`
  }
  const { title, rating, card } = run.nodes
  const label = `Request ${run.sku}. Required title ${title}, optional rating ${rating}, required card ${card}.`
  const box = (name, status, detail) =>
    `<div class="step ${status} ${name === "card" ? "wide" : ""}">${name}<small>${name === "rating" ? "optional" : "required"}</small><strong>${detail}</strong></div>`
  return `<div class="flow"><div class="sky"></div>
 <div class="compact" role="img" aria-label="${label}">
 <div class="step wide start">request · "${run.sku}"</div><div class="split"></div>
 ${box("title", title, title === "ok" ? (run.sku === "mars" ? "Mars Atlas" : "Moon Atlas") : title)}
 ${box("rating", rating, rating === "ok" ? "4.8" : card === "ok" ? 'failed → ""' : rating)}
 <div class="split join ${card === "skipped" ? "broken" : ""}"></div>
 ${box("card", card, card === "ok" ? "ready" : card)}</div><svg class="graph" role="img" aria-label="${label}" viewBox="0 0 552 244">
 ${wire("M130 112 C176 112 167 49 218 49", title)}
 ${wire("M130 112 C176 112 167 175 218 175", rating)}
 ${wire("M334 49 C390 49 376 112 422 112", card)}
 ${wire("M334 175 C390 175 376 112 422 112", card === "skipped" ? card : "ok")}
 <g fill="var(--accent)"><path d="M81 22l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM470 173l2 9 9 2-9 2-2 9-2-9-9-2 9-2z"/><circle cx="451" cy="38" r="3"/><circle cx="135" cy="194" r="2"/></g>
 ${node(72, 112, "request", "input", '"' + run.sku + '"')}
 ${node(276, 49, "title", title, title === "ok" ? (run.sku === "mars" ? "Mars Atlas" : "Moon Atlas") : title)}
 ${node(276, 175, "rating", rating, rating === "ok" ? "4.8" : card === "ok" ? 'failed → ""' : rating)}
 ${node(480, 112, "card", card, card === "ok" ? "ready" : card)}</svg></div>`
}
// A required failure cancels unfinished work. In the C++ example the
// title fails before the rating lookup can finish.
function recordedRun() {
  const run = runs[scenario]
  if (lang === 2 && run.sku === "sun") return { ...run, nodes: { ...run.nodes, rating: "skipped" } }
  return run
}
function demo() {
  const r = recordedRun(),
    ok = r.status === "ok"
  return `<div class="demo"><div class="selector" role="group" aria-label="Recorded example runs">${["Normal", "No rating", "Missing book"].map((name, i) => `<button data-case="${i}" aria-pressed="${scenario === i}">${name}</button>`).join("")}</div>
 ${graphDrawing(r)}
 <div class="result" aria-live="polite"><div class="out"><span class="${r.status}">${icon(ok ? "check" : "cross", 15)}${r.status}</span><code>${ok ? r.output : "Missing title"}</code></div>
 <p class="desc">${["Nodes are required by default. Only the rating can be left out.", "Rating is optional. Its fallback is an empty string, so the card shows only the title.", "The required title failed. Jabba skips the card." + (lang === 2 ? " In this run the rating was cancelled." : " The rating also failed in this run.")][scenario]}</p></div></div>`
}
const starry = () =>
  `<svg class="stars" aria-hidden="true" viewBox="0 0 1350 790" preserveAspectRatio="xMidYMin slice">${Array.from({ length: 152 }, (_, i) => `<circle cx="${(i * 87.15 + i * i * 109.3) % 1350}" cy="${(i * i * 28.85 + 165.22 * i + 55) % 780}" r="${(i % 4) * 0.32 + 0.35}" fill="#b9b8ff" opacity="${(i % 9) * 0.063 + 0.1}"/>`).join("")}<g stroke="#ad95ff" opacity=".14" fill="none" transform="rotate(-12 675 370)"><ellipse cx="675" cy="370" rx="760" ry="275"/><ellipse cx="675" cy="370" rx="815" ry="302"/><circle cx="116" cy="184" r="4" fill="#dfceff"/></g></svg>`
let lang = 0
const langs = ["Python", "Rust", "C++"],
  names = ["book.py", "src/main.rs", "book.cpp"],
  folders = ["python", "rust", "cpp"]
function tabs() {
  return `<div class="langs" role="group" aria-label="Example language">${langs.map((n, i) => `<button data-lang="${i}" aria-pressed="${i === lang}">${n}</button>`).join("")}</div>`
}
let showingNodes = true
function sample() {
  const key = recordedRun().sku
  const titles = ["@node()", "let title =", "auto title ="]
  const ends = ["@node()\nasync def card", "let card =", "auto card ="]
  const src = samples[lang]
  const nodes = src.slice(src.indexOf(titles[lang]), src.indexOf(ends[lang])).trimEnd()
  const lines =
    lang === 0
      ? nodes.replace("@node()", "@node()  # required by default")
      : "// Required by default\n" +
        nodes
          .replace(/^    /gm, "")
          .replace(/^(let|auto) rating =/m, "\n$1 rating =")
          .replace(
            "}).optional().default_value(string{}));",
            "})\n    .optional().default_value(string{}));",
          )
  const graph = [
    `@graph("book")
def book(request):
    name = title(request)
    stars = rating(request)
    return card(name, stars)

catalog = book.build()
run = catalog.run("${key}")
print(asyncio.run(run).output)`,
    `let catalog = g.compile_with_output(&card)?;
let run = block_on(
    catalog.run("${key}".into())
)?;
println!("{}", run.output.unwrap());`,
    `auto catalog = g.compile_with_output(card);
auto run = catalog.run_blocking("${key}");
if (!run.ok()) return 1;
std::cout << *run.output << '\\n';`,
  ][lang]
  const content = showingNodes ? lines : graph
  const switches = `<div class="snippetNav" role="group" aria-label="Code excerpt">${["Nodes", "Run"].map((name, i) => `<button data-part="${i}" aria-pressed="${showingNodes === (i === 0)}">${name}</button>`).join("")}</div>`
  const painted = content
    .split("\n")
    .map((line) => {
      const isRule = showingNodes && (line.includes("optional") || line.includes(".default("))
      const actual = line.startsWith("//") ? `<i class="comment">${esc(line)}</i>` : hilite(line)
      return isRule ? `<mark>${actual}</mark>` : actual
    })
    .join("\n")
  return `<div class="code excerpt"><div class="filetop">${switches}<span class="filename">${names[lang]}</span><button aria-label="Copy full ${names[lang]}" class="copy" data-copy data-full>${icon("copy", 16)} Copy full file</button></div><pre tabindex="0"><code>${painted}</code></pre></div>`
}
const nodePolicy = () =>
  `Nodes are <strong>required by default</strong>. A card needs a title, but it can display a book without a rating. We mark only <code>rating</code> as optional with <code>${lang ? ".optional()" : "optional=True"}</code>. If that lookup fails, Jabba passes an empty string to <code>card</code>.`

const buttons = () =>
  `${tabs()}<div class="actionrow">${cta("Start with " + langs[lang])}${link("web", "Integrations")}</div>`
function features() {
  return `<section class="features">
 <div><h3>Use your web stack</h3><p>Keep routes, middleware and validation in your app. Run a pipeline from the handler.</p>${link("web", "Web frameworks")}</div>
 <div><h3>Handle partial failures</h3><p>Set a deadline for the request. If an optional lookup fails, its consumers receive the fallback you chose.</p>${link("execution", "Timeouts and records")}</div>
 <div><h3>Mix languages</h3><p>Call Rust or C++ nodes from any of the three hosts in the same process via the C ABI.</p>${link("mix", "Build a native node")}</div>
 </section>`
}
function home() {
  return `<main class="space">${starry()}<div class="wrap"><section class="hero"><h1>Async request <span>pipelines.</span></h1><p class="lead">Run independent steps concurrently, handle failures and inspect each run. Use Jabba inside your Python, Rust or C++ service.</p>${buttons()}</section>
<div class="studio panel"><div id="excerpt" style="display:contents">${sample()}</div>${demo()}</div>${features()}</div></main>`
}
const pages = [
  ["home", "", "Overview", "Jabba · Request pipelines"],
  ["guide", "", "Your first graph", "Python · Rust · C++"],
  ["guide", "install", "Install Jabba", "Requirements · Git"],
  ["guide", "install", "Install for Python", "pip · virtual environment", 0],
  ["guide", "install", "Install for Rust", "Cargo", 1],
  ["guide", "install", "Install for C++", "Clang · C++20", 2],
  ["guide", "write", "Write the graph", "Book catalog · nodes"],
  ["guide", "run", "Run the example", "Outputs and records"],
  ["guide", "change", "Try a fallback", "Optional nodes · defaults"],
  ["mix", "", "Mix languages", "Interoperability · reuse a Rust or C++ node in Python · FFI"],
  ["mix", "prepare", "Prepare a directory", "macOS · Linux · Python host"],
  ["mix", "export", "Export a native node", "Rust · C++ · rating_node"],
  ["mix", "attach", "Connect to Python", "GraphSpec · ffi.load · ffi.foreign"],
  ["mix", "hosts", "Supported languages", "Host and node compatibility · C ABI"],
  ["mix", "debug", "Troubleshoot native nodes", "Shared library · type_mismatch"],
  ["execution", "", "Timeouts and records", "Node timeout · request deadline · fallback"],
  [
    "execution",
    "record",
    "Read the run record",
    "RequestStat · to_record · request_id · duration_ms · error_kind",
  ],
  ["execution", "cancel", "Caller cancellation", "Cleanup · request record"],
  ["web", "", "Web frameworks", "Integrations · HTTP · handlers"],
  ["web", "python", "Python · FastAPI", "create_app · app.py · uvicorn · handler", 0],
  ["web", "registry", "Graph registry", "GraphRegistry · register · resolve · service key", 0],
  ["web", "rust", "Rust · axum", "State · Tokio · async handler", 1],
  ["web", "cpp", "C++ · Drogon", "Executor · queueInLoop · run_async", 2],
  ["api", "", "Reference", "Core API · errors and execution"],
  ["api", "nodes", "Nodes", "@node · timeout · optional=True · default_factory · options", 0],
  ["api", "nodes", "Rust nodes", "node · deps · run_sync · optional · default", 1],
  ["api", "nodes", "C++ nodes", "node · deps · optional · default_value", 2],
  ["api", "graphs", "Rust graphs", "compile_with_output · run_with · RunOptions", 1],
  ["api", "graphs", "C++ graphs", "compile_with_output · run_async · run_blocking", 2],
  [
    "api",
    "errors",
    "Python errors",
    "NodeFailedError · GraphTimeoutError · GraphCompileError · CancelledError",
    0,
  ],
  ["api", "errors", "Rust errors", "RunError · NodeFailed · GraphTimeout", 1],
  ["api", "errors", "C++ errors", "RunResult · failed_node · ok()", 2],
  ["execution", "compare", "Run both limits", "Compare a node timeout with the graph deadline"],
  ["execution", "deadline", "Limit the whole request", "Graph timeout · deadline"],
  ["execution", "node-time", "Limit one node", "Per-node timeout"],
  ["mix", "try", "Run both cases", "Votes · rating · fallback"],
  ["mix", "boundary", "Data types", "Array · numeric buffer · vector · C ABI"],
  ["api", "graphs", "Python graphs", "@graph · build · run · output", 0],
  ["api", "errors", "Error handling", "Cancellation · deadlines"],
]
function guide() {
  const clone = "git clone --depth 1 https://github.com/anrealm/jabba.git"
  const install = [
    clone + "\npython -m pip install ./jabba/python",
    `cargo new --edition 2021 book_demo
cd book_demo
${clone}
cargo add jabba --path ./jabba/rust`,
    clone,
  ][lang]
  const how = [
    "Use Python 3.12 or later and Git in a fresh virtual environment.",
    "Use Rust 1.75 or later, Cargo and Git. Stay in the new project directory.",
    "Use a C++20 compiler and Git. Jabba is header-only. The command below uses Clang 16 or later.",
  ][lang]
  const command = [
    "python book.py",
    "cargo run --quiet --bin book_demo",
    "clang++ -std=c++20 -pthread -Ijabba/cpp/include book.cpp -o book\n./book",
  ][lang]
  const desc = [
    "The <code>@graph</code> function describes the connections. During <code>build()</code>, <code>name</code> and <code>stars</code> are handles for future results. Jabba passes the actual strings to <code>card</code> at run time.",
    "The builder returns typed handles. Pass them to <code>.deps()</code> to connect the lookups to the card. The one-element tuple <code>(&amp;sku,)</code> represents a single input.",
    "The builder returns typed handles. Pass them to <code>jabba::deps</code> to connect the lookups to the card. The two lookups are coroutines. The last step joins the strings synchronously.",
  ][lang]
  const place = [
    "Save this file as <code>book.py</code> next to the cloned folder.",
    "Replace the contents of <code>src/main.rs</code> with this program.",
    "Save this file as <code>book.cpp</code> next to the cloned folder.",
  ][lang]
  const run = ['catalog.run("moon")', 'catalog.run("moon".into())', 'catalog.run_blocking("moon")'][
    lang
  ]
  return docs(
    `<div class="eyebrow">Tutorial</div><h1>Your first graph</h1>
<p class="lead">Build a book card from two independent lookups. Keep the title even when there’s no rating.</p>${tabs()}
<h2 id="install">Install Jabba</h2><p>${how}</p>${code(install, "Terminal", true)}
<h2 id="write">Write the graph</h2><p>${place} The example uses local data, so it needs no external services.</p>
<p>${nodePolicy()}</p>
${code(samples[lang], names[lang])}
<p>${desc}</p>
<h2 id="run">Run the example</h2>
${code(command, "Terminal", true)}<div class="output">Moon Atlas · 4.8</div>
<p>${lang ? 'This command-line example waits for the graph to finish. In a server, use the <a href="' + href("web", lang === 1 ? "rust" : "cpp") + '">async API</a> instead.' : "The request goes to both lookups. When their results are ready, Jabba passes them to <code>card</code>."}</p>
<h2 id="change">Try a fallback</h2>
<p>Change <code>"moon"</code> to <code>"mars"</code> in <code>${run}</code>, then run the same command again.</p>
<div class="output">Mars Atlas</div>
<p>The rating lookup fails for <code>"mars"</code>. With the empty string as its fallback, <code>card</code> returns just the title. The run record shows that <code>rating</code> failed even though the graph succeeded.</p>
<div class="note"><strong>What if the title is missing?</strong> Try <code>"sun"</code>. The required <code>title</code> fails and <code>card</code> never starts. ${lang === 2 ? "This program exits with code 1. In this run Jabba cancels the rating lookup, so its status is <code>skipped</code>." : "In this run the rating lookup also fails. The program reports an error for the required title."} The status of independent work depends on what finishes before cancellation.</div>
<div class="actionrow">${cta("Web frameworks", "web")}${link("execution", "Timeouts and records")}</div>`,
    [
      ["install", "Install Jabba"],
      ["write", "Write the graph"],
      ["run", "Run the example"],
      ["change", "Try a fallback"],
    ],
  )
}
function web() {
  const view = folders[lang]
  const webName = ["Python · FastAPI", "Rust · axum", "C++ · Drogon"][lang]
  const title = ["app.py", "src/bin/server.rs", "server.cpp"][lang]
  const setup = [
    "Save this file next to <code>book.py</code>. Jabba’s app factory starts the graph runner, manages node lifecycles and provides <code>/ping</code> and <code>/metrics</code>.",
    "From the tutorial’s <code>book_demo</code> directory, add axum, Tokio and JSON support. The server stores one compiled graph in <code>State</code>. Each handler awaits a new run. Tested with Rust 1.95 and axum 0.8.",
    "On Debian 13, install the development packages below as root. The adapter queues work on Drogon’s event loop. Its lifetime covers all requests. <code>run_async</code> returns immediately and the callback sends the response.",
  ][lang]
  const deps = [
    "",
    "cargo add axum@0.8 serde_json@1\ncargo add tokio@1 --features macros,rt-multi-thread,net\nmkdir -p src/bin",
    "apt-get update\napt-get install g++ libdrogon-dev libjsoncpp-dev libtrantor-dev",
  ][lang]
  const start = [
    "python -m uvicorn app:app",
    "cargo run --bin server",
    files["build-server.sh"] + "\n./server",
  ][lang]
  const ext = lang === 1 ? "rs" : "cpp"
  const registry =
    lang === 0
      ? `<h2 id="registry">One route, several graphs</h2>
 <p>The example above runs the default graph. Use a <code>GraphRegistry</code> when a request key selects a different compiled graph. A missing or unknown key selects the default.</p>
 ${code('registry = GraphRegistry(default=standard)\nregistry.register("vip", premium)\n\nregistry.resolve("vip")      # premium\nregistry.resolve("unknown")  # standard', "Two compiled graphs · excerpt")}
 <p>The <a href="${repo}/blob/master/python/examples/demo_scoring/app.py">scoring example</a> passes the service key from one route to the runner. Both graphs share the scoring steps. Only the VIP response doubles the score.</p>`
      : ""
  return docs(
    `<div class="eyebrow">Integrations</div><h1>Web frameworks</h1>
 <p class="lead">Build the graph once at startup. Let your framework handle HTTP and run the graph for each request.</p>${tabs()}
 <div class="pipeline">GET /books/moon ${icon("arrow", 16)} <b>Jabba</b> ${icon("arrow", 16)} JSON</div>
 <h2 id="${view}">${webName}</h2>
 <p>Start with <a href="${href("guide", "install")}">the ${langs[lang]} tutorial</a>. ${setup}</p>
 ${deps ? code(deps, lang === 2 ? "Debian 13 · root" : "Terminal", true) : ""}
 ${
   lang
     ? `<p>Save the complete file as <code>${title}</code> ${lang === 1 ? "inside <code>book_demo</code>" : "next to <code>book.cpp</code>"}. It includes the tutorial graph in <code>make_catalog</code>. In this example <code>title</code> only fails for a missing book, so the handler maps that failure to HTTP 404. If you add a database, handle connection errors separately.</p>
 <details class="source"><summary>Complete file · ${title}</summary>${code(files["server." + ext], title)}</details>
 <details open class="source"><summary>How the handler works</summary>${code(files["handler." + ext], webName + " · excerpt")}</details>`
     : code(server, title)
 }
 <h2 id="serve">Start the server</h2>
 <p>Run as your regular user. Start one server at a time on port 8000.</p>
 ${code(start, "Terminal", true)}
 <h2 id="requests">Try three requests</h2>
 <p>In another terminal, check the HTTP status and body for each book.</p>
 ${code(["moon", "mars", "sun"].map((s) => "curl -i http://127.0.0.1:8000/books/" + s).join("\n"), "Terminal", true)}
 <div class="tablebox"><table><thead><tr><th>Book</th><th>HTTP</th><th>Result</th></tr></thead><tbody>
 <tr><th>moon</th><td>200</td><td>Moon Atlas · 4.8</td></tr>
 <tr><th>mars</th><td>200</td><td>Mars Atlas</td></tr>
 <tr><th>sun</th><td>404</td><td>${lang ? "Empty body" : "Book not found"}</td></tr></tbody></table></div>
 <p>A successful response has a <code>card</code> field. For a missing book, ${lang ? "the handler returns an empty 404 response" : "FastAPI returns a JSON error with a <code>detail</code> field"}. Stop the server with Ctrl+C.</p>
 ${registry}
 <h2 id="interop">Mix languages in one process</h2>
 <p>Keep HTTP handling in your app and reuse individual nodes from a Rust or C++ library through the C ABI.</p>${link("mix", "Build a native node")}`,
    [
      [view, webName],
      ["serve", "Start the server"],
      ["requests", "Try it"],
      ...(lang ? [] : [["registry", "Graph registry"]]),
      ["interop", "Mix languages"],
    ],
  )
}
function nativeApi() {
  const rust = lang === 1
  const rows = rust
    ? [
        [
          "node(name).deps(inputs)",
          "Nodes are required by default. Connect typed handles. Use .run for an async function or .run_sync for a short synchronous step. Set .optional().default(value) for a fallback.",
        ],
        [
          "compile_with_output(&card)",
          "Compile once. Await catalog.run(request) inside a service. Pass RunOptions to catalog.run_with(request, options) for a deadline. Read output and stat from the successful run.",
        ],
        [
          "RunError",
          "Handle NodeFailed and GraphTimeout. Dropping the run future cancels the run.",
        ],
      ]
    : [
        [
          "jabba::node(name, deps, fn)",
          "Nodes are required by default. Pass typed handles via jabba::deps. Use .optional().default_value(value) for a fallback. An optional node needs a default if its value feeds another node or is the graph output.",
        ],
        [
          "compile_with_output(card)",
          "Compile once. Use co_await catalog.run(request, executor) or run_async in a service. Use run_blocking in a command-line program.",
        ],
        [
          "RunResult",
          "Check ok() before using the output. On node failure, inspect failed_node and stat. A run cancelled by its caller has no stat.",
        ],
      ]
  return docs(
    `<div class="eyebrow">Reference</div><h1>Core API</h1>${tabs()}${rows.map(([name, desc], i) => `<h2 id="${["nodes", "graphs", "errors"][i]}">${["Nodes", "Graphs", "Errors"][i]}</h2><dl><dt>${esc(name)}</dt><dd>${desc}</dd></dl>`).join("")}<a href="${repo}/blob/master/${folders[lang]}/README.md">${langs[lang]} on GitHub ${icon("up")}</a>`,
    [
      ["nodes", "Nodes"],
      ["graphs", "Graphs"],
      ["errors", "Errors"],
    ],
  )
}

function docs(content, toc) {
  return `<main class="wrap docgrid"><nav class="rail" aria-label="Documentation"><b>Get started</b>${nav("home", "Overview")}${nav("guide", "Your first graph")}${nav("execution", "Timeouts & records")}<b>Reference</b>${nav("api", "Core API")}${nav("api", "Error handling", "errors")}<b>Integrations</b>${nav("web", "Web frameworks")}${nav("mix", "Mix languages")}
 <b>More on GitHub</b>${[
   ["Python", "python"],
   ["Rust", "rust"],
   ["C++", "cpp"],
   ["C ABI specification", "spec/ffi.md"],
 ]
   .map(
     ([n, url]) =>
       `<a href="${repo}/blob/master/${url.includes(".") ? url : url + "/README.md"}">${n} ${icon("up", 13)}</a>`,
   )
   .join("")}</nav>
 <article>${content}</article><nav class="toc" aria-label="On this page"><b>On this page</b>${toc.map(([id, n]) => nav(page, n, id)).join("")}</nav></main>`
}
function api() {
  if (lang !== 0) return nativeApi()
  return docs(
    `<div class="eyebrow">Reference</div><h1>Core API</h1>${tabs()}
<p class="lead">The decorators, methods and exceptions used to build and run a graph.</p>
<h2 id="nodes">Nodes</h2><dl><dt>@node()</dt><dd>Wrap an async function. Its name becomes the node name unless you pass <code>name</code>. Test a function directly with <code>await title.fn("moon")</code>.</dd>
<dt>timeout</dt><dd>Maximum time in seconds for one node. The default is <code>None</code>, with no per-node limit.</dd>
<dt>optional · default · default_factory</dt><dd>Nodes are required by default. To let the graph continue after a node fails, set <code>optional=True</code> and supply a fallback if another node consumes this value or if it is the graph output. A required dependency that fails still stops the graph. Use <code>default=None</code> to pass an explicit <code>None</code> or <code>default_factory=list</code> for a fresh list. A factory must be synchronous and take no arguments.</dd>
<dt>node.options(...)</dt><dd>Override a name or policy for one placement, for example <code>rating.options(timeout=0.1)</code>. The original node stays unchanged.</dd></dl>
<h2 id="graphs">Graphs</h2><dl><dt>@graph("book")</dt><dd>Decorate a regular function that wires the nodes together. Return the handle of the output node. Jabba supplies <code>request</code> and <code>ctx</code> if declared.</dd>
<dt>book.build(**params)</dt><dd>Check the graph and compile it for reuse. Pass any fixed build parameters here.</dd>
<dt>await catalog.run(request, timeout=None)</dt><dd>Run once. Get the designated output from <code>result.output</code>, all node outputs from <code>result.outputs</code> and execution details from <code>result.stat</code>. The optional timeout applies to the whole graph.</dd></dl>
<h2 id="errors">Errors and cancellation</h2><dl><dt>GraphCompileError</dt><dd>The graph is invalid. Check the message and <code>error.kind</code> before serving requests.</dd>
<dt>NodeFailedError</dt><dd>A required node failed or timed out, or a fallback factory failed. Inspect <code>error.node</code>, <code>error.__cause__</code> and <code>error.stat</code>.</dd>
<dt>GraphTimeoutError</dt><dd>The graph exceeded its deadline. See <code>error.stat</code> for the status of each node.</dd>
<dt>asyncio.CancelledError</dt><dd>Cancelling the run stops pending work cooperatively and propagates cancellation to the caller. A synchronous fallback factory raising this exception causes a node failure instead.</dd></dl><div class="actionrow">${cta("Your first graph", "guide")}<a class="textlink" href="${repo}/blob/master/docs/cancellation.md">Cancellation on GitHub ${icon("up")}</a></div>`,
    [
      ["nodes", "Nodes"],
      ["graphs", "Graphs"],
      ["errors", "Errors"],
    ],
  )
}

const chapters = {
  home: ["Overview", home],
  guide: ["Your first graph", guide],
  api: ["Core API", api],
  web: ["Web frameworks", web],
  mix: ["Mix languages", mix],
  execution: ["Timeouts and records", execution],
}

function show() {
  const [[, p, anchor], params] = fragment()
  lang = Math.max(0, folders.indexOf(params.get("lang")))
  if (p === "web" && folders.includes(anchor)) lang = folders.indexOf(anchor)
  if (p === "web" && anchor === "registry") lang = 0
  if (p === "mix") {
    nativeChoice =
      params.get("node") === "rust" ? "Rust" : params.get("node") === "cpp" ? "C++" : null
    platform =
      params.get("os") === "linux"
        ? "Linux"
        : params.get("os") === "mac"
          ? "macOS"
          : /Mac/.test(navigator.platform)
            ? "macOS"
            : "Linux"
  }
  page = Object.hasOwn(chapters, p) ? p : "home"
  const [title, render] = chapters[page]
  document.title = "Jabba · " + title
  $("#site").innerHTML =
    header() +
    render() +
    `<footer class="wrap"><span>Jabba &nbsp; / &nbsp; MIT</span><a href="${repo}/tree/master/python">Python ${icon("up", 13)}</a><a href="${repo}/tree/master/rust">Rust ${icon("up", 13)}</a><a href="${repo}/tree/master/cpp">C++ ${icon("up", 13)}</a><a href="${repo}">GitHub ${icon("up", 13)}</a></footer>`
  const part = anchor && document.getElementById(anchor)
  if (part && part.tagName === "H2") part.scrollIntoView()
  else scrollTo(0, 0)
  highlight()
}
function highlight() {
  const ids = Array.from(document.querySelectorAll("article h2")).filter(
    (h) => h.getBoundingClientRect().top <= 135,
  )
  document
    .querySelectorAll(".toc a")
    .forEach((a) =>
      a.classList.toggle(
        "active",
        !!ids.length && a.hash.split("?")[0].endsWith("/" + ids.at(-1).id),
      ),
    )
}
function filter() {
  const term = $("#query").value.toLowerCase().trim()
  const matchLanguage = langs.findIndex((name) => name.toLowerCase() === term)
  const guideLanguage = matchLanguage < 0 ? lang : matchLanguage
  const entries = pages.filter(([p, id, name, desc]) =>
    term ? (name + " " + desc).toLowerCase().includes(term) : !id,
  )
  const weight = ([p, id, name, desc, i]) =>
    (name.toLowerCase().includes(term) ? 2 : 0) + (i === lang ? 1 : 0)
  if (term) entries.sort((a, b) => weight(b) - weight(a))
  $("#hits").innerHTML =
    entries
      .map(
        ([p, id, name, desc, i]) =>
          `<a href="${href(p, id, p === "guide" ? (i ?? guideLanguage) : i)}">${name}<small>${desc}</small></a>`,
      )
      .join("") || "<p>No results. Try “timeout” or “node”.</p>"
}

function findPage() {
  $("#query").value = ""
  filter()
  $("#finder").showModal()
  $("#query").focus()
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("button,a")
  if (!el) {
    if (e.target === $("#finder")) $("#finder").close()
    return
  }
  const d = el.dataset
  if ("lang" in d) {
    lang = Number(d.lang)
    nativeChoice = null
    const target = fragment()[0][2]
    remember(
      page === "web" && (folders.includes(target) || target === "registry")
        ? folders[lang]
        : target,
    )
    const y = el.getBoundingClientRect().top
    const group = Array.from(document.querySelectorAll(".langs")).indexOf(el.parentElement)
    const focus = el.matches(":focus-visible")
    show()
    const btn = document.querySelectorAll(".langs")[group].querySelector("[aria-pressed=true]")
    scrollBy(0, btn.getBoundingClientRect().top - y)
    if (focus) btn.focus({ preventScroll: true })
    return
  }

  if (el.tagName === "A") {
    if ($("#finder").open) $("#finder").close()
    if (el.hash && el.hash === location.hash) show()
  }
  if ("find" in d) findPage()
  if ("close" in d) $("#finder").close()
  if ("part" in d) {
    const focus = el.matches(":focus-visible")
    showingNodes = d.part === "0"
    $("#excerpt").innerHTML = sample()
    if (focus) $("#excerpt [aria-pressed=true]").focus({ preventScroll: true })
    return
  }
  if ("case" in d) {
    const focus = el.matches(":focus-visible")
    scenario = Number(d.case)
    el.closest(".demo").outerHTML = demo()
    if ($("#excerpt")) $("#excerpt").innerHTML = sample()
    if (focus) $("#site [data-case][aria-pressed=true]").focus({ preventScroll: true })
  }
  if ("copy" in d) {
    const original = el.dataset.restore || el.innerHTML
    el.dataset.restore = original
    const pre = el.closest(".code").querySelector("pre")
    const full = "full" in d
    const value = full
      ? samples[lang].replace(
          /(catalog\.run(?:_blocking)?\()"moon"/,
          (_, prefix) => prefix + '"' + recordedRun().sku + '"',
        )
      : pre.textContent
    let ok = false
    try {
      await navigator.clipboard.writeText(value)
      ok = true
    } catch {
      const tmp = document.createElement("textarea")
      tmp.value = value
      tmp.style.cssText = "position:fixed;opacity:0;left:0;top:0"
      document.body.append(tmp)
      tmp.select()
      try {
        ok = document.execCommand("copy")
      } catch {}
      tmp.remove()
      el.focus({ preventScroll: true })
    }
    el.innerHTML = ok ? icon("check", 16) + " Copied" : "Copy failed"
    setTimeout(() => (el.innerHTML = original), 1600)
  }
})
$("#query").oninput = filter
window.onkeydown = (e) => {
  if ($("#finder").open) {
    if (e.target === $("#query") && e.key === "Enter") {
      e.preventDefault()
      $("#hits a")?.click()
    }
    if (e.target === $("#query") && e.key === "ArrowDown") {
      e.preventDefault()
      $("#hits a")?.focus()
    }
    return
  }
  if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") || e.key === "/") {
    e.preventDefault()
    findPage()
    return
  }
}
window.addEventListener("scroll", highlight, { passive: true })
window.addEventListener("hashchange", show)
show()
