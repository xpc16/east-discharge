"""Exercise the offline demo by default, or the published site with --url."""

import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def run(engine="chrome", video=False, url=None):
    issues = []
    using_chrome = engine == "chrome"
    with sync_playwright() as p:
        browser = (
            p.chromium.launch(channel="chrome", args=["--enable-unsafe-swiftshader"])
            if using_chrome
            else p.webkit.launch()
        )
        page = browser.new_page(viewport=dict(width=1440, height=900), device_scale_factor=2)
        page.on("pageerror", lambda x: issues.append(x.message))
        page.on("console", lambda x: issues.append(x.text[:450]) if x.type == "error" else None)

        def failed(request):
            # A seek or closing the player cancels the old byte ranges in both engines.
            media = "/media/stream/" in request.url or request.url.endswith("/media/EAST.mp4")
            if media and request.failure in {"cancelled", "net::ERR_ABORTED"}:
                return
            issues.append((request.url, request.failure))

        page.on("requestfailed", failed)
        page.goto(url or (root / "index.html").as_uri(), wait_until="domcontentloaded", timeout=120_000)
        page.wait_for_function("window.Sim&&Sim.ready===true")
        assert page.evaluate("Sim.state.frame.xp.length") == 1
        print(engine, "first_view_ms", page.evaluate("Math.round(performance.now())"))
        page.wait_for_function("Object.keys(Sim.data).length === 4", timeout=90_000)
        print(engine, "all_cases_ms", page.evaluate("Math.round(performance.now())"))
        page.click("[data-config=usn]")
        assert page.evaluate("Sim.state.frame.xp[0][1]>0")
        page.click("[data-config=dn]")
        assert page.evaluate("Sim.state.frame.legs.length") == 4
        page.click("[data-config=lim]")
        assert page.evaluate("Sim.state.frame.xp.length") == 0
        page.click("[data-config=lsn]")
        page.click("#compareShapes")
        assert page.locator(".caseCard").count() == 4
        page.locator("#compareTime").fill("1.164")
        assert page.locator("#compareValue").inner_text() == "1.164 s"
        page.click("#flatCompare")
        page.click("[data-case=dn]")
        assert page.evaluate('Sim.state.config=="dn" && Sim.state.t===5.109')
        page.click("[data-config=lsn]")
        page.click("#restart")
        page.click("#play")
        page.wait_for_timeout(200)
        assert page.evaluate("Sim.state.t<0 && Sim.state.playing")
        page.keyboard.press("Space")
        assert page.evaluate("!Sim.state.playing")
        page.keyboard.press("ArrowRight")
        page.click('[data-stage="6"]')
        page.click("#zoom")
        page.click("#force")
        page.click("#focus")
        page.keyboard.press("Escape")
        assert not page.evaluate('document.querySelector("#slice").classList.contains("focused")')
        page.click("[data-tab=coils]")
        page.click('[data-coil="11"]')
        assert page.evaluate("Sim.state.coil") == 11
        page.click("[data-tab=profiles]")
        page.click("[data-tab=waves]")
        page.click("[data-ending=disrupt]")
        page.wait_for_timeout(350)
        page.click("#play")
        assert page.evaluate("Sim.state.t>7.5 && Sim.state.t<7.5007 && Sim.state.frame.dis")
        page.click("#info")
        page.click("#compare")
        assert page.evaluate("Sim.state.reference && Sim.state.t==5.109")
        page.click("#hint")
        page.click("#zoom")
        if video:
            page.click("#film")
            movie = page.locator("video")
            page.wait_for_function("document.querySelector('video').currentTime>0.25", timeout=25000)
            assert movie.evaluate("v=>v.videoWidth===1920 && v.videoHeight===1080 && !v.error")
            print("video", movie.evaluate("v=>[v.currentSrc, v.duration]"))
            for target in [93, 10.25]:
                movie.evaluate("(v,t)=>{v.currentTime=t}", target)
                page.wait_for_function(
                    """t => {
                      const v = document.querySelector('video');
                      return !v.seeking && !v.paused && !v.error && v.readyState >= 2 &&
                          v.currentTime > t+0.35 && v.currentTime < t+3;
                    }""",
                    arg=target,
                    timeout=25000,
                )
            page.click("#close")
        page.evaluate("Sim.seek(3.)")
        print(
            "playback",
            page.evaluate("""async()=>{
          Sim.play();const a=performance.now(), times=[];
          for(let i=0;i<75;i++){await new Promise(r=>requestAnimationFrame(r));times.push(performance.now())}
          Sim.pause();let dt=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
          return {fps:Math.round(75000/(times.at(-1)-a)),median:dt[36],p95:dt[69]}
        }"""),
        )
        print(
            "sampling",
            page.evaluate("""()=>{
           const a=performance.now();let n=0;
           for(const config of Object.keys(Sim.data))for(const end of ['normal','disrupt']){
             Sim.state.config=config;Sim.state.end=end;Sim.prepare();
             for(let i=0;i<=500;i++){
               const f=Sim.sample(Sim.physical(i/500*Sim.state.duration));n++;
               if(!(f.ip>=-1e-9&&f.w>=-1e-9))throw Error('Invalid scalars');
               if(f.gs&&(!f.paths||!Number.isFinite(f.paths[0])))throw Error('Missing contours');
             }
           }
           const ms=performance.now()-a;
           Sim.configure('lsn','normal');Sim.seek(5.109);
           return {n,total_ms:Math.round(ms),us_per_frame:Math.round(1000*ms/n)}
        }"""),
        )
        for w, h in [
            (1920, 1080),
            (1512, 900),
            (1440, 810),
            (1280, 720),
            (1140, 700),
            (1024, 768),
            (834, 1112),
            (390, 844),
            (360, 780),
        ]:
            page.set_viewport_size(dict(width=w, height=h))
            bounds = page.evaluate("""()=>{
             let problems=[];
             for(const tab of ['waves','profiles','coils']){
               Sim.tab(tab);
               for(const sel of ['#slice','.narrative','.signals','.tabpage:not([hidden])','#coilRows','.machine','.controls','header']){
                 const d=document.querySelector(sel);
                 if(d.clientWidth>0&&(d.scrollWidth-d.clientWidth>2||d.scrollHeight-d.clientHeight>2))problems.push([tab,sel,d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight]);
               }
               if(document.body.scrollWidth>innerWidth+2)problems.push('body width');
               if(document.getElementById('rz').clientHeight<340)problems.push('short chart');
               if(tab==='coils'&&document.getElementById('coilHistory').clientHeight<26)problems.push('short coils');
             }
             Sim.tab('waves');return problems;
             }""")
            if bounds:
                issues.append([w, h, bounds])
        print("issues", json.dumps(issues, ensure_ascii=False))
        browser.close()
        if issues:
            raise SystemExit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=["chrome", "webkit"], nargs="?", default="chrome")
    parser.add_argument("--url", help="Full address of the published demo")
    parser.add_argument("--video", action="store_true", help="Also check MP4 playback")
    run(**vars(parser.parse_args()))
