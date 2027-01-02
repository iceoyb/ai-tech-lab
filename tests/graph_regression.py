#!/usr/bin/env python3
"""Offline real-browser regression and SVG comparison; no server or deployment."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import statistics
import subprocess
from playwright.sync_api import sync_playwright

CHECKS = r'''({ticks, samples}) => {
  const $ = s => document.querySelector(s), nodes = () => [...document.querySelectorAll('#graphSvg circle')], edges = () => [...document.querySelectorAll('#graphSvg line')], labels = () => [...document.querySelectorAll('#graphSvg .labels text')];
  const visible = () => getComputedStyle($('.labels')).display !== 'none' && +getComputedStyle($('.labels')).opacity > 0;
  const change = (el, checked) => { el.checked = checked; el.dispatchEvent(new Event('change', {bubbles:true})); simulation.stop(); };
  const draw = () => simulation.on('tick')();
  const inputs = [...document.querySelectorAll('#categoryFilter input')];
  const cat = inputs.reduce((a,b) => allNodes.filter(n=>n.category===a.dataset.cat).length < allNodes.filter(n=>n.category===b.dataset.cat).length ? a : b);
  const result = {}, checks = {};
  const test = (name, fn) => { try { checks[name] = !!fn(); } catch(e) { checks[name] = String(e); } };
  simulation.stop(); simulation.tick(10); draw();
  test('initial counts', () => nodes().length === allNodes.length && edges().length === allEdges.length && labels().length === allNodes.length);
  test('geometry', () => nodes().every(e=>+e.getAttribute('cx')===e.__data__.x && +e.getAttribute('cy')===e.__data__.y) && edges().every(e=>['x1','y1','x2','y2'].every((k,i)=>+e.getAttribute(k)===[e.__data__.source.x,e.__data__.source.y,e.__data__.target.x,e.__data__.target.y][i])));
  for (const shown of [true,false]) {
    change($('#showLabels'), shown); simulation.alpha(1);
    const total = [], force = [], render = [];
    for (let i=0;i<ticks+8;i++) { const a=performance.now(); simulation.tick(); const b=performance.now(); draw(); const c=performance.now(); if(i>=8){total.push(c-a);force.push(b-a);render.push(c-b);} }
    result[shown?'shown':'hidden'] = {total,force,render};
  }
  const kept = nodes().find(e=>e.__data__.category!==cat.dataset.cat), id=kept.__data__.id;
  kept.__data__.x=0; kept.__data__.y=0;
  change(cat,false);
  test('filter membership', () => nodes().length===allNodes.filter(n=>n.category!==cat.dataset.cat).length && edges().length===allEdges.filter(e=>e.source.category!==cat.dataset.cat&&e.target.category!==cat.dataset.cat).length);
  test('hidden labels survive filter', () => !visible());
  test('DOM identity', () => nodes().find(e=>e.__data__.id===id)===kept);
  test('zero coordinate', () => kept.__data__.x===0&&kept.__data__.y===0);
  change(cat,true); draw(); change($('#showLabels'),true);
  test('labels restored at current coordinates', () => visible() && labels().every(e=>+e.getAttribute('x')===e.__data__.x&&+e.getAttribute('y')===e.__data__.y));
  const filter=[];
  for(let i=0;i<samples;i++) for(const checked of [false,true]) {
    const before=new Set([...nodes(),...edges(),...labels()]); const t=performance.now(); change(cat,checked); draw(); const ms=performance.now()-t;
    const after=new Set([...nodes(),...edges(),...labels()]); filter.push({ms,churn:[...before].filter(e=>!after.has(e)).length+[...after].filter(e=>!before.has(e)).length});
  }
  result.filter={category:cat.dataset.cat,samples:filter};
  for(const input of inputs) change(input,false);
  test('empty filter',()=>nodes().length===0&&edges().length===0&&labels().length===0);
  for(const input of inputs) change(input,true); draw();
  test('restore all',()=>nodes().length===allNodes.length&&edges().length===allEdges.length&&labels().length===allNodes.length);
  const el=nodes()[0]; el.dispatchEvent(new MouseEvent('mouseover',{clientX:120,clientY:250,bubbles:true}));
  test('tooltip',()=>$('#tooltip h5').textContent===el.__data__.title&&getComputedStyle($('#tooltip')).display==='block');
  el.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}));
  test('tooltip hide',()=>getComputedStyle($('#tooltip')).display==='none');
  svg.call(zoom.transform,d3.zoomIdentity.translate(11,22).scale(2));
  test('zoom',()=>g.attr('transform')==='translate(11,22) scale(2)'&&zoom.scaleExtent().join(',')==='0.2,5');
  svg.call(zoom.transform,d3.zoomIdentity); simulation.stop();
  return {checks,...result};
}'''

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repo',type=Path,default=Path(__file__).resolve().parents[1]); p.add_argument('--base-ref',default='20b957ce8762fdb3bd1636e660a9cda5518f8a73')
    p.add_argument('--d3',type=Path,required=True,help='local D3 v7 bundle'); p.add_argument('--chromium'); p.add_argument('--data',type=Path,help='override data for a separately identified fixture'); p.add_argument('--rounds',type=int,default=3); p.add_argument('--ticks',type=int,default=60); p.add_argument('--samples',type=int,default=5); p.add_argument('--out',type=Path,default=Path('graph-results.json')); a=p.parse_args()
    if min(a.rounds,a.ticks,a.samples)<1: p.error('positive sample counts required')
    repo=a.repo.resolve(); base=subprocess.check_output(['git','-C',str(repo),'show',a.base_ref+':scripts/graph.js']).decode('utf-8'); candidate=(repo/'scripts/graph.js').read_text(encoding='utf-8'); css=(repo/'styles/main.css').read_text(encoding='utf-8'); html=(repo/'graph.html').read_text(encoding='utf-8'); data=(a.data or repo/'data/graph.json').read_text(encoding='utf-8'); d3=a.d3.read_text(encoding='utf-8')
    def script(s): return '<script>'+s.replace('</script','<\\/script')+'</script>'
    boot='window.fetch=async url=>{if(url!=="data/graph.json")throw Error("unexpected fetch "+url);return new Response('+json.dumps(data)+');};'
    html=html.replace('<link rel="stylesheet" href="styles/main.css">','<style>'+css+'</style>').replace('<script src="https://d3js.org/d3.v7.min.js"></script>',script(boot)+script(d3))
    def sha(s): return hashlib.sha256(s.encode()).hexdigest()
    report={'base_ref':a.base_ref,'source_sha256':{'base':sha(base),'candidate':sha(candidate),'data':sha(data),'d3':sha(d3),'html':sha(html),'css':sha(css)},'data_override':str(a.data) if a.data else None,'raw':{'base':[],'candidate':[]}}
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=a.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage']); report['chromium']=browser.version
        for round_no in range(a.rounds):
            modes=[('base',base),('candidate',candidate)];
            if round_no%2: modes.reverse()
            for name,source in modes:
                page=browser.new_page(viewport={'width':1280,'height':900},device_scale_factor=1); errors=[]; page.on('pageerror',lambda e:errors.append(str(e))); page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
                page.set_content(html.replace('<script src="scripts/graph.js"></script>',script(source)),wait_until='load'); page.wait_for_function("typeof simulation!=='undefined' && simulation && document.querySelector('#graphSvg circle')")
                row=page.evaluate(CHECKS,{'ticks':a.ticks,'samples':a.samples}); page.evaluate('resetZoom()'); page.wait_for_function('d3.zoomTransform(svg.node()).k===1 && d3.zoomTransform(svg.node()).x===0 && d3.zoomTransform(svg.node()).y===0'); page.set_viewport_size({'width':390,'height':844}); page.wait_for_function("svg.node().viewBox.baseVal.width===document.querySelector('.graph-container').clientWidth"); row['checks']['resize']=page.evaluate("svg.node().viewBox.baseVal.height===document.querySelector('.graph-container').clientHeight"); row['checks']['no errors']=not errors; row['errors']=errors; report['raw'][name].append(row); page.close()
        browser.close()
    def stat(xs): return {'median':statistics.median(xs),'p95':sorted(xs)[math.ceil(len(xs)*.95)-1]}
    report['summary']={}
    for name,rows in report['raw'].items():
        report['summary'][name]={s:{k:stat([x for row in rows for x in row[s][k]]) for k in ('total','force','render')} for s in ('shown','hidden')}
        report['summary'][name]['filter']={k:stat([r[k] for row in rows for r in row['filter']['samples']]) for k in ('ms','churn')}
        report['summary'][name]['failures']=[{k:v for k,v in row['checks'].items() if v is not True} for row in rows]
    a.out.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8'); print(json.dumps(report['summary'],ensure_ascii=False,indent=2))
    return int(any(any(v is not True for v in row['checks'].values()) for row in report['raw']['candidate']))

if __name__=='__main__': raise SystemExit(main())
