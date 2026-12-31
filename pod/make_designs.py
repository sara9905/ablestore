"""Render the print files. Usage: python3 make_designs.py FONT_DIR
FONT_DIR holds unpacked @fontsource/anton, shrikhand, playfair-display and graduate (SIL OFL)."""
import base64, pathlib, sys
from playwright.sync_api import sync_playwright

F = pathlib.Path(sys.argv[1])
def face(name, pkg, file, style="normal"):
    data = base64.b64encode(next(F.glob(f"*{pkg}*/package/files/{file}")).read_bytes()).decode()
    return f"@font-face{{font-family:{name};font-style:{style};src:url(data:font/woff2;base64,{data})}}"
CSS = "".join([face("Anton", "anton", "anton-latin-400-normal.woff2"),
    face("Groovy", "shrikhand", "shrikhand-latin-400-normal.woff2"),
    face("Editorial", "playfair-display", "playfair-display-latin-700-normal.woff2"),
    face("Editorial", "playfair-display", "playfair-display-latin-700-italic.woff2", "italic"),
    face("Varsity", "graduate", "graduate-latin-400-normal.woff2")])

def lines(font, *rows):
    """rows: (text, size_px, extra_css)"""
    return "".join(f'<div class="l" style="font-family:{font};font-size:{s}px;{x}">{t}</div>' for t, s, x in rows)

# slug: (artwork html, ink, shirt colour)
DESIGNS = {
    "offline": (lines("Editorial", ("Offline", 430, "font-style:italic"), ("IS THE NEW", 130, "letter-spacing:24px;margin-top:60px"),
                      ("LUXURY", 300, "letter-spacing:10px")), "#F4EDE0", "#1D2A38"),
    "leftearly": (lines("Anton", ("I CAME.", 340, ""), ("I SAW.", 340, ""), ("I LEFT", 340, "color:#D94F30"), ("EARLY.", 340, "color:#D94F30")),
                  "#1E1E1E", "#F4EDE0"),
    "airplane": (lines("Varsity", ("AIRPLANE", 250, ""), ("MODE", 390, "margin:40px 0"), ("CLUB", 250, ""),
                       ("★ EST. 2027 ★", 110, "letter-spacing:12px;margin-top:80px")), "#F4EDE0", "#8C2F39"),
    "softlife": (lines("Groovy", ("Soft Life", 360, "transform:rotate(-5deg)"), ("hard deadlines", 165, "color:#F2B134;margin-top:90px")),
                 "#F28FAD", "#1E1E1E"),
    "outofoffice": (lines("Groovy", ("emotionally", 220, ""), ("out of", 340, "color:#F2B134"), ("office", 400, "color:#F2B134")),
                    "#F4EDE0", "#2F4A3C"),
    "overthinking": (lines("Varsity", ("OVERTHINKING", 160, ""), ("24/7", 520, "margin:50px 0"), ("VARSITY TEAM", 150, "")),
                     "#2B59C3", "#F4EDE0"),
}
out = pathlib.Path(__file__).parent / "designs"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/opt/pw-browsers/chromium')
    pg = b.new_page(viewport={"width": 1500, "height": 1800}, device_scale_factor=3)
    for slug, (art, ink, shirt) in DESIGNS.items():
        pg.set_content(f"""<style>{CSS}
        html,body{{margin:0;background:transparent;width:1500px;height:1800px}}
        body{{display:flex;flex-direction:column;align-items:center;justify-content:center;color:{ink};text-align:center}}
        .l{{white-space:nowrap;line-height:1.08}}</style>{art}""")
        pg.evaluate("""async()=>{await document.fonts.ready;for(const e of document.querySelectorAll('.l')){
          let s=parseFloat(e.style.fontSize);while(e.scrollWidth>1500||e.getBoundingClientRect().width>1400){s-=10;e.style.fontSize=s+'px';
          if(s<60)break;const r=document.createRange();r.selectNodeContents(e);if(r.getBoundingClientRect().width<=1400)break}}}""")
        pg.screenshot(path=str(out / f"{slug}.png"), omit_background=True)
        pg.add_style_tag(content=f"html,body{{background:{shirt}!important}}")
        pg.screenshot(path=str(out / f"{slug}-preview.jpg"), type="jpeg", quality=82, scale="css")
    b.close()
