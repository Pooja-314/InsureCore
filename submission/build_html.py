"""Markdown -> print-ready HTML (Mermaid blocks become <div class=mermaid>). Then render_pdf.mjs prints with Chrome."""
import html, pathlib, re, sys
import markdown

ROOT = pathlib.Path(__file__).resolve().parent
CSS = """
@page { size: A4; margin: 22mm 16mm 20mm 16mm; }
* { box-sizing: border-box; }
body { font-family: Inter, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10.5pt; line-height: 1.5; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always;
  background: linear-gradient(135deg, #1f42b8, #3b6cf6 60%, #6366f1); color: white; padding: 28mm 18mm; margin: -22mm -16mm 0; }
.cover .brand { font-size: 13pt; font-weight: 700; letter-spacing: .04em; }
.cover h1 { font-size: 34pt; margin: 0 0 6mm; border: 0; color: white; }
.cover .sub { font-size: 16pt; opacity: .95; }
.cover table { color: white; border: 0; font-size: 10pt; width: auto; }
.cover td { border: 0; padding: 1.5mm 8mm 1.5mm 0; background: transparent !important; }
.toc { page-break-after: always; }
.toc h2 { border: 0; }
.toc ol { columns: 1; padding-left: 5mm; } .toc li { margin: 1.4mm 0; }
h1 { font-size: 17pt; color: #1f42b8; border-bottom: 2px solid #dbe6fe; padding-bottom: 2mm; margin-top: 9mm; page-break-after: avoid; }
h1.break { page-break-before: always; margin-top: 0; }
h2 { font-size: 13pt; color: #1e293b; page-break-after: avoid; }
p, li { orphans: 3; widows: 3; }
table { border-collapse: collapse; width: 100%; margin: 3mm 0; font-size: 9pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th { background: #eef4ff; color: #1f42b8; text-align: left; }
th, td { border: 1px solid #dbe3ef; padding: 1.6mm 2.2mm; vertical-align: top; }
tr:nth-child(even) td { background: #f8fafc; }
code { font-family: "JetBrains Mono", Consolas, monospace; font-size: 8.6pt; background: #f1f5f9; padding: .2mm 1mm; border-radius: 1mm; word-break: break-word; }
pre { background: #0f172a; color: #e2e8f0; padding: 3mm 4mm; border-radius: 2mm; font-size: 8.4pt; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; }
pre code { background: none; color: inherit; padding: 0; }
figure { margin: 4mm 0 6mm; page-break-inside: avoid; text-align: center; }
figure img { max-width: 100%; max-height: 118mm; border: 1px solid #cbd5e1; border-radius: 2mm; box-shadow: 0 1mm 3mm rgba(15,23,42,.12); }
figcaption { font-size: 8.8pt; color: #475569; margin-top: 1.5mm; }
p:has(+ .mermaid), h1:has(+ .mermaid), h2:has(+ .mermaid) { break-after: avoid; page-break-after: avoid; }
.mermaid { text-align: center; margin: 4mm 0 6mm; page-break-inside: avoid; }
.mermaid svg { max-width: 100% !important; max-height: 150mm; height: auto; }
.figlabel { font-size: 8.5pt; color: #64748b; text-align: center; margin-top: -3mm; margin-bottom: 4mm; }
"""

def build(src: str, out: str, doc_no: str):
    text = (ROOT / "src" / src).read_text()
    meta = dict(re.findall(r"^(\w+): (.+)$", text.split("---")[1], re.M))
    body_md = text.split("---", 2)[2]
    diagrams = []
    def mer(m):
        diagrams.append(m.group(1))
        return f"\n\nMERMAID_{len(diagrams)-1}\n\n"
    body_md = re.sub(r"```mermaid\n(.*?)```", mer, body_md, flags=re.S)
    h = markdown.markdown(body_md, extensions=["tables", "fenced_code", "sane_lists"])
    fig = [0]
    def figure(m):
        fig[0] += 1
        src_path = (ROOT / "src" / m.group(2)).resolve()
        assert src_path.exists(), src_path
        return f'<figure><img src="file://{src_path}" alt="{html.escape(m.group(1))}"><figcaption>Figure {fig[0]}: {html.escape(m.group(1))}</figcaption></figure>'
    h = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)" ?/?></p>', figure, h)
    dcount = [0]
    def dia(m):
        dcount[0] += 1
        return f'<div class="mermaid">{html.escape(diagrams[int(m.group(1))])}</div><p class="figlabel">Diagram {dcount[0]}</p>'
    h = re.sub(r"<p>MERMAID_(\d+)</p>", dia, h)
    heads = re.findall(r"<h1>(.*?)</h1>", h)
    h = re.sub(r"<h1>", '<h1 class="break">', h, count=1)
    toc = "".join(f"<li>{re.sub(r'^\d+\. ', '', t)}</li>" for t in heads)
    cover = f"""<section class="cover"><div class="brand">◆ InsureCore</div>
<div><h1>{meta['title']}</h1><div class="sub">{meta['subtitle']}</div></div>
<table><tr><td>Document</td><td>{doc_no}</td></tr><tr><td>Version</td><td>1.0.0</td></tr><tr><td>Date</td><td>December 2026</td></tr>
<tr><td>Author</td><td>Pooja Singh</td></tr><tr><td>Repository</td><td>github.com/Pooja-314/InsureCore</td></tr>
<tr><td>Data</td><td>Synthetic only · sandbox payments</td></tr></table></section>"""
    mermaid_js = pathlib.Path("/tmp/mm/node_modules/mermaid/dist/mermaid.min.js").as_uri()
    doc = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{meta['title']} — {meta['subtitle']}</title><style>{CSS}</style>
<script src="{mermaid_js}"></script></head><body>{cover}<section class="toc"><h2>Contents</h2><ol>{toc}</ol></section>{h}
<script>mermaid.initialize({{startOnLoad:false, theme:'neutral', securityLevel:'strict', flowchart:{{htmlLabels:false}}, fontFamily:'Inter, Segoe UI, Arial'}});
mermaid.run({{querySelector:'.mermaid'}}).then(()=>{{document.body.dataset.ready='1'}}).catch(e=>{{document.body.dataset.ready='err:'+e.message}});</script></body></html>"""
    (ROOT / out).write_text(doc)
    print(out, f"{len(heads)} sections, {fig[0]} figures, {len(diagrams)} diagrams")

build("overview.md", "build/overview.html", "Project Overview & Demonstration Guide")
build("architecture.md", "build/architecture.html", "Software Architecture & System Design")
