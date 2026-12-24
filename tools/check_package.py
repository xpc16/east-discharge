"""Exercise all physical phases from the unpacked demonstration with networking offline."""

from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with (
    TemporaryDirectory() as path,
    ZipFile(root / "EAST-离线演示.zip") as archive,
    sync_playwright() as api,
):
    archive.extractall(path)
    b = api.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
    ctx = b.new_context(offline=True, viewport={"width": 1360, "height": 800})
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(e.message))
    pg.on(
        "request",
        lambda r: errors.append("network request: " + r.url) if r.url.startswith("http") else None,
    )
    pg.goto((Path(path) / "index.html").resolve().as_uri())
    print(
        pg.evaluate("""()=>{
      let n=0;
      for(let key of Object.keys(Sim.labels)){
        for(let ending of ['normal','disrupt']){
          Sim.configure(key,ending);
          for(const a of Sim.state.chapters){
            for(let frac of [0,.5,.999]){
              Sim.seek(a.start+frac*(a.end-a.start));
              if(document.body.innerText.includes('NaN')||document.body.innerText.includes('undefined'))throw Error('bad ui '+key+a.label);
              n++;
            }
          }
          Sim.seek(Sim.state.max);
        }
      }
      Sim.configure('lsn','normal');Sim.seek(5.109);
      return {frames:n, ready:Sim.ready, panel:document.querySelector('#topology').textContent}
    }""")
    )
    pg.click("#info")
    with pg.expect_download() as event:
        pg.click('a[download][href$=".csv"]')
    d = event.value
    print("CSV", d.suggested_filename, d.path().stat().st_size)
    pg.click("#close")
    pg.click("#film")
    pg.wait_for_function("document.querySelector('video').currentTime>0")
    print("movie", pg.evaluate('document.querySelector("video").duration'))
    pg.click("#close")
    pg.click("[data-config=dn]")
    pg.click("#compareShapes")
    pg.wait_for_timeout(140)
    print("compare", pg.locator(".caseCard").count())
    print("errors", errors)
    assert not errors
    b.close()
