"""Render the print files. Usage: python3 make_designs.py FONT_DIR
FONT_DIR holds unpacked @fontsource/cairo and @fontsource/anton (SIL OFL)."""
import base64, pathlib, sys
from playwright.sync_api import sync_playwright

F = pathlib.Path(sys.argv[1])
def face(name, weight, pkg, file):
    data = base64.b64encode(next(F.glob(f"*{pkg}*/package/files/{file}")).read_bytes()).decode()
    return f"@font-face{{font-family:{name};font-weight:{weight};src:url(data:font/woff2;base64,{data})}}"
CSS = "".join([face("Cairo", 900, "cairo", "cairo-arabic-900-normal.woff2"),
               face("Cairo", 700, "cairo", "cairo-latin-700-normal.woff2"),
               face("Anton", 400, "anton", "anton-latin-400-normal.woff2")])

# slug, Arabic, transliteration, English line, ink, shirt colour
DESIGNS = [
    ("yalla", "يلا", "YALLA", "we were leaving an hour ago", "#F2B134", "#1D2A38"),
    ("maalesh", "معلش", "MAALESH", "it is fine. it is not fine.", "#F4EDE0", "#2F4A3C"),
    ("khalas", "خلاص", "KHALAS", "end of discussion", "#D94F30", "#F4EDE0"),
    ("yaani", "يعني", "YA3NI", "i know what i mean", "#2B59C3", "#F4EDE0"),
    ("sahtein", "صحتين", "SAHTEIN", "now eat one more plate", "#F4EDE0", "#8C2F39"),
    ("habibi", "حبيبي", "HABIBI", "also for the parking guy", "#F28FAD", "#1E1E1E"),
]
out = pathlib.Path(__file__).parent / "designs"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/opt/pw-browsers/chromium')
    pg = b.new_page(viewport={"width": 1500, "height": 1800}, device_scale_factor=3)
    for slug, ar, tr, en, ink, shirt in DESIGNS:
        pg.set_content(f"""<style>{CSS}
        html,body{{margin:0;background:transparent;width:1500px;height:1800px}}
        body{{display:flex;flex-direction:column;align-items:center;justify-content:center;color:{ink};text-align:center}}
        #ar{{font:900 520px/1.45 Cairo;white-space:nowrap}} #tr{{font:400 230px/1.2 Anton;letter-spacing:14px;margin-top:130px}}
        #en{{font:700 66px/1.35 Cairo;max-width:1250px;margin-top:20px}}</style>
        <div id=ar dir=rtl lang=ar>{ar}</div><div id=tr>{tr}</div><div id=en>{en}</div>""")
        pg.evaluate("""async()=>{await document.fonts.ready;const e=document.getElementById('ar');
          let s=520;while(e.scrollWidth>1400){s-=10;e.style.fontSize=s+'px'}}""")
        pg.screenshot(path=str(out / f"{slug}.png"), omit_background=True)
        # flat preview: the artwork on the shirt colour
        pg.add_style_tag(content=f"html,body{{background:{shirt}!important}}")
        pg.screenshot(path=str(out / f"{slug}-preview.jpg"), type="jpeg", quality=82, scale="css")
    b.close()
