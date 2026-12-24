"""Exercise the offline demo by default, or the published site with --url."""

import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def check_track(page):
    def measure(target):
        state = page.evaluate("""() => {
          const track=document.querySelector('#track').getBoundingClientRect();
          const dot=document.querySelector('#thumb').getBoundingClientRect();
          return [Sim.presentation()/Sim.state.duration, (dot.left+dot.width/2-track.left)/track.width, Sim.state.t, Sim.state.playing, track.width];
        }""")
        assert abs(state[0] - target) * state[4] <= 1.6, (target, state)
        assert abs(state[1] - target) * state[4] <= 1.6, (target, state)
        assert not state[3]

    for end in ["normal", "disrupt"]:
        page.evaluate("end=>{Sim.configure('lsn',end);Sim.seek(2.67);Sim.play()}", end)
        bar = page.locator("#track").bounding_box()
        left, w, y = bar["x"], bar["width"], bar["y"] + bar["height"] / 2
        for part in [0.15, 0.77, 0.96, 0.36]:
            page.mouse.click(left + part * w, y)
            measure(part)
        thumb = page.locator("#thumb").bounding_box()
        page.mouse.move(thumb["x"] + thumb["width"] / 2, y)
        page.mouse.down()
        assert page.locator("#track").evaluate("el=>el.classList.contains('dragging')")
        for part in [0.82, 0.47, 1.06, -0.08, 0.71]:
            page.mouse.move(left + part * w, y - 60, steps=3)
            measure(min(1, max(0, part)))
        page.mouse.up()
        assert not page.locator("#track").evaluate("el=>el.classList.contains('dragging')")
        page.mouse.move(left + w * 0.1, y)
        measure(0.71)
    page.evaluate("()=>{Sim.configure('lsn','normal');Sim.seek(5.109)}")


def check_force_colors(page):
    """Check three shared colors, independent winding fills and unoutlined vectors."""
    assert page.locator("#force").get_attribute("aria-pressed") == "true"
    assert page.locator("#legend.vectors").count() == 1
    page.evaluate("""() => {
      const ctx=document.getElementById('rz').getContext('2d');
      const original={rotate:ctx.rotate,fill:ctx.fill,stroke:ctx.stroke,strokeRect:ctx.strokeRect,fillText:ctx.fillText};
      const names={}, arrows=[], packs=[], style=document.createElement('span').style;
      let angle=null, lastFill=null;
      ctx.rotate=function(a){angle=a; return original.rotate.call(this,a)};
      ctx.stroke=function(...args){
        if (angle!==null) throw Error('Unexpected arrow outline');
        return original.stroke.apply(this,args);
      };
      ctx.fill=function(...args){
        lastFill={color:this.fillStyle,alpha:this.globalAlpha};
        if (angle!==null) { arrows.push({...lastFill,angle}); angle=null; }
        return original.fill.apply(this,args);
      };
      ctx.strokeRect=function(...args){
        packs.push({...lastFill,outline:this.strokeStyle});
        return original.strokeRect.apply(this,args);
      };
      ctx.fillText=function(str,...args){
        if (/^PF[0-9]+$/.test(str)) names[str]=this.fillStyle;
        return original.fillText.call(this,str,...args);
      };
      try { Sim.drawSection(Sim.state.frame); } finally { Object.assign(ctx,original); }
      if (new Set(arrows.map(a=>a.color)).size!==3 || arrows.length!==14)
        throw Error('Expected 14 arrows in 3 colors');
      for (const [i,{name,color,group}] of Sim.coils.entries()) {
        const [fr,fz]=Sim.state.frame.bycoil[i];
        const match=arrows.findIndex(a=>a.color===color && a.alpha===1 &&
            Math.abs(a.angle-Math.atan2(-fz,fr))<1e-6);
        if (color!==Sim.coilGroups[group].color || names[name]!==color || match<0)
          throw Error(name+' label or arrow mismatch');
        arrows.splice(match,1);
        if (!Sim.state.zoom) {
          const peak=Math.max(...Sim.stream().map(f=>Math.abs(f.pf[i])));
          const opacity=peak ? Math.abs(Sim.state.frame.pf[i])/peak : 0;
          if (packs[i].color!==color || packs[i].outline!==color || Math.abs(packs[i].alpha-opacity)>1e-6)
            throw Error(name+' fill mismatch');
        }
        const label=document.querySelector('[data-coil="'+i+'"] span');
        style.color=color;
        if (getComputedStyle(label).color!==style.color) throw Error(name+' table mismatch');
      }
    }""")


def check_force_labels(page):
    """Find the labels actually drawn on the canvas, then exercise their hit areas."""
    labels = page.evaluate("""() => {
      const canvas=document.getElementById('rz'), rect=canvas.getBoundingClientRect();
      const ctx=canvas.getContext('2d'), original=ctx.fillText, labels={};
      ctx.fillText=function(str,x,y,...rest) {
        if (/^PF[0-9]+$/.test(str)) labels[str]=[rect.left+x+5,rect.top+y];
        return original.call(this,str,x,y,...rest);
      };
      try { Sim.repaint(); } finally { ctx.fillText=original; }
      return labels;
    }""")
    assert set(labels) == {f"PF{i}" for i in range(1, 15)}
    for n in range(1, 15):
        name = f"PF{n}"
        page.mouse.move(*labels[name])
        assert page.locator("#mapTip").inner_text().startswith(name + " ·")
        page.mouse.click(*labels[name])
        assert page.evaluate("Sim.state.coil") == n - 1
        assert page.locator("#coilCopy").inner_text().startswith(name + " ")
        check_force_colors(page)
    page.click("[data-tab=waves]")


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
        check_force_colors(page)
        page.wait_for_function("Object.keys(Sim.data).length === 4", timeout=90_000)
        print(engine, "all_cases_ms", page.evaluate("Math.round(performance.now())"))
        check_track(page)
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
        check_force_colors(page)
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
        description = page.locator(".narrative").inner_text()
        assert "平顶维持" in description and "径向力平衡" in description
        page.click("#force")
        assert description == page.locator(".narrative").inner_text()
        assert page.locator("#force").get_attribute("aria-pressed") == "false"
        assert page.locator("#legend.vectors").count() == 0
        page.click("#force")
        check_force_colors(page)
        assert page.locator("#coilRows .cs").count() == 6
        assert page.locator("#coilRows .df").count() == 4
        assert page.locator("#coilRows .outer").count() == 4
        check_force_labels(page)
        assert description == page.locator(".narrative").inner_text()
        page.click("#focus")
        page.keyboard.press("Escape")
        assert not page.evaluate('document.querySelector("#slice").classList.contains("focused")')
        page.click("[data-tab=coils]")
        page.click('[data-coil="11"]')
        assert page.evaluate("Sim.state.coil") == 11
        assert description == page.locator(".narrative").inner_text()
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
        check_force_colors(page)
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
            (2560, 1440),
            (1920, 1080),
            (1512, 900),
            (1440, 810),
            (1366, 620),
            (1280, 720),
            (1280, 570),
            (1140, 700),
            (1024, 768),
            (1024, 540),
            (900, 560),
            (800, 500),
            (760, 450),
            (834, 1112),
            (390, 844),
            (360, 780),
        ]:
            page.set_viewport_size(dict(width=w, height=h))
            bounds = page.evaluate("""()=>{
             let problems=[];
             for(const tab of ['waves','profiles','coils']){
               Sim.tab(tab);
               for(const sel of ['#slice','#legend','.narrative','#detail','.signals','.tabpage:not([hidden])','#coilRows','.machine','.controls','#chapters','header']){
                 const d=document.querySelector(sel);
                 if(d.clientWidth>0&&(d.scrollWidth-d.clientWidth>2||d.scrollHeight-d.clientHeight>2))problems.push([tab,sel,d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight]);
               }
               if(document.body.scrollWidth>innerWidth+2)problems.push('body width');
               const desktop=innerWidth>=760 && innerWidth>innerHeight;
               if(desktop && document.documentElement.scrollHeight>innerHeight+1)problems.push('body height');
               if(document.getElementById('rz').clientHeight<Math.min(340,innerHeight-208))problems.push('short chart');
               if(tab==='coils'&&document.getElementById('coilHistory').clientHeight<35)problems.push('short coils');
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
