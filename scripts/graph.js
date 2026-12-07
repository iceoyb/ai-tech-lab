// 知识图谱可视化
// 注：所有数据来自本地生成的 graph.json，无用户输入，安全可控

const CATEGORY_COLORS = {
  '架构': '#6ee7b7',
  '算法': '#60a5fa',
  '工具': '#fbbf24',
  '应用': '#f472b6',
  '趋势': '#c084fc',
  '工程': '#fb923c',
  '理论': '#34d399',
  '学术': '#a78bfa',
  '测试': '#f87171',
  '未分类': '#6b7280'
};

let allNodes = [], allEdges = [];
let simulation, svg, g, zoom;
const activeCategories = new Set();
const edgeKeys = new WeakMap();
let nodeDrag, link, node;
let linkElements = [], nodeElements = [], labelElements = [];
let labelsVisible = true;

document.addEventListener('DOMContentLoaded', () => {
  loadGraph();
});

async function loadGraph() {
  try {
    const res = await fetch('data/graph.json');
    const data = await res.json();
    
    allNodes = data.nodes;
    allEdges = data.edges;
    allEdges.forEach((edge, i) => edgeKeys.set(edge, i));
    
    // 更新统计
    document.getElementById('gsNodes').textContent = data.stats.total_nodes.toLocaleString();
    document.getElementById('gsEdges').textContent = data.stats.total_edges.toLocaleString();
    
    // 构建分类筛选器
    const categories = Object.keys(data.stats.categories).sort((a, b) => data.stats.categories[b] - data.stats.categories[a]);
    const filterEl = document.getElementById('categoryFilter');
    categories.forEach(cat => {
      activeCategories.add(cat);
      const label = document.createElement('label');
      label.innerHTML = `
        <input type="checkbox" checked data-cat="${cat}">
        <span class="cat-dot" style="background: ${CATEGORY_COLORS[cat] || '#6b7280'}"></span>
        ${cat} (${data.stats.categories[cat]})
      `;
      label.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) activeCategories.add(cat);
        else activeCategories.delete(cat);
        updateFilter();
      });
      filterEl.appendChild(label);
    });
    
    initGraph();
  } catch (e) {
    console.error('图谱加载失败', e);
    document.getElementById('gsNodes').textContent = '0';
    document.getElementById('gsEdges').textContent = '0';
  }
}

function initGraph() {
  const container = document.querySelector('.graph-container');
  const width = container.clientWidth;
  const height = container.clientHeight;
  
  svg = d3.select('#graphSvg')
    .attr('viewBox', [0, 0, width, height]);
  
  // defs for glow
  const defs = svg.append('defs');
  const filter = defs.append('filter').attr('id', 'glow');
  filter.append('feGaussianBlur').attr('stdDeviation', '2').attr('result', 'coloredBlur');
  const feMerge = filter.append('feMerge');
  feMerge.append('feMergeNode').attr('in', 'coloredBlur');
  feMerge.append('feMergeNode').attr('in', 'SourceGraphic');
  
  // 缩放
  zoom = d3.zoom()
    .scaleExtent([0.2, 5])
    .on('zoom', (e) => {
      g.attr('transform', e.transform);
    });
  
  svg.call(zoom);
  
  g = svg.append('g');
  for (const name of ['links', 'nodes', 'labels']) g.append('g').attr('class', name);
  nodeDrag = drag();
  labelsVisible = document.getElementById('showLabels')?.checked ?? true;
  
  // 初始化力导向图
  simulation = d3.forceSimulation(allNodes)
    .force('link', d3.forceLink(allEdges).id(d => d.id).distance(80).strength(0.3))
    .force('charge', d3.forceManyBody().strength(-120))
    .force('center', d3.forceCenter(width / 2, height / 2))
    .force('collision', d3.forceCollide().radius(18));
  
  simulation.on('tick', drawPositions);
  renderGraph(allNodes, allEdges);
  
  // 响应式
  window.addEventListener('resize', () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    svg.attr('viewBox', [0, 0, w, h]);
    simulation.force('center', d3.forceCenter(w / 2, h / 2));
    simulation.alpha(0.3).restart();
  });
}

function renderGraph(nodes, edges) {
  link = g.select('.links').selectAll('line').data(edges, d => edgeKeys.get(d))
    .join(enter => enter.append('line')
      .attr('stroke', '#2a3a55')
      .attr('stroke-opacity', 0.5)
      .attr('stroke-width', d => Math.sqrt(d.weight) || 1)
      .each(function() { drawLink(this); }));

  node = g.select('.nodes').selectAll('circle').data(nodes, d => d.id)
    .join(enter => enter.append('circle')
      .attr('r', d => 6 + (d.mastery || 0) * 8)
      .attr('fill', d => CATEGORY_COLORS[d.category] || '#6b7280')
      .attr('fill-opacity', 0.85)
      .attr('stroke', d => CATEGORY_COLORS[d.category] || '#6b7280')
      .attr('stroke-width', 1.5)
      .style('cursor', 'pointer')
      .call(nodeDrag)
      .on('mouseover', showTooltip)
      .on('mouseout', hideTooltip)
      .on('click', (e, d) => highlightNode(d, node, link))
      .each(function() { drawNode(this); }));

  const label = g.select('.labels').selectAll('text').data(nodes, d => d.id)
    .join(enter => enter.append('text')
      .text(d => truncate(d.title, 20))
      .attr('font-size', '10px')
      .attr('fill', '#94a3b8')
      .attr('text-anchor', 'middle')
      .attr('dy', -10)
      .style('pointer-events', 'none')
      .style('opacity', 0.8)
      .each(function() { if (labelsVisible) drawLabel(this); }));

  linkElements = link.nodes();
  nodeElements = node.nodes();
  labelElements = label.nodes();
  g.select('.labels').style('display', labelsVisible ? null : 'none');
}

function drawLink(el) {
  const {source, target} = el.__data__;
  el.setAttribute('x1', source.x);
  el.setAttribute('y1', source.y);
  el.setAttribute('x2', target.x);
  el.setAttribute('y2', target.y);
}

function drawNode(el) {
  const {x, y} = el.__data__;
  el.setAttribute('cx', x);
  el.setAttribute('cy', y);
}

function drawLabel(el) {
  const {x, y} = el.__data__;
  el.setAttribute('x', x);
  el.setAttribute('y', y);
}

function drawPositions() {
  linkElements.forEach(drawLink);
  nodeElements.forEach(drawNode);
  drawLabels();
}

function drawLabels() {
  if (labelsVisible) labelElements.forEach(drawLabel);
}

function drag() {
  function dragstarted(event, d) {
    if (!event.active) simulation.alphaTarget(0.3).restart();
    d.fx = d.x;
    d.fy = d.y;
  }
  function dragged(event, d) {
    d.fx = event.x;
    d.fy = event.y;
  }
  function dragended(event, d) {
    if (!event.active) simulation.alphaTarget(0);
    d.fx = null;
    d.fy = null;
  }
  return d3.drag()
    .on('start', dragstarted)
    .on('drag', dragged)
    .on('end', dragended);
}

function showTooltip(event, d) {
  const tooltip = document.getElementById('tooltip');
  const container = document.querySelector('.graph-container');
  const rect = container.getBoundingClientRect();
  
  tooltip.innerHTML = `
    <h5>${d.title}</h5>
    <div style="color: var(--text-dim); margin-bottom: 6px;">分类：${d.category} · 深度：${'⭐'.repeat(d.depth || 1)}</div>
    <div>标签：${(d.tags || []).map(t => `<span style="display:inline-block;background:var(--bg-hover);padding:1px 6px;border-radius:4px;font-size:10px;margin:1px;">${t}</span>`).join('')}</div>
    <div class="tt-meta">添加于 ${(d.created_at || '').split('T')[0]}</div>
  `;
  tooltip.style.display = 'block';
  
  const x = event.clientX - rect.left + 15;
  const y = event.clientY - rect.top + 15;
  tooltip.style.left = Math.min(x, rect.width - 300) + 'px';
  tooltip.style.top = Math.min(y, rect.height - 200) + 'px';
}

function hideTooltip() {
  document.getElementById('tooltip').style.display = 'none';
}

function highlightNode(d, node, link) {
  // 简单实现：点击无操作，hover 已经够了
  // 可以扩展：点击后高亮关联节点
}

function updateFilter() {
  const filteredNodes = allNodes.filter(n => activeCategories.has(n.category));
  const nodeIds = new Set(filteredNodes.map(n => n.id));
  const filteredEdges = allEdges.filter(e => 
    nodeIds.has(typeof e.source === 'object' ? e.source.id : e.source) &&
    nodeIds.has(typeof e.target === 'object' ? e.target.id : e.target)
  );
  
  // D3 初始化未定义或 NaN 的坐标，保留合法的 0 坐标与已布局位置。
  hideTooltip();
  simulation.nodes(filteredNodes);
  simulation.force('link').links(filteredEdges);
  simulation.alpha(0.5).restart();
  
  renderGraph(filteredNodes, filteredEdges);
}

function resetZoom() {
  if (!svg || !zoom) return;
  svg.transition().duration(500).call(
    zoom.transform,
    d3.zoomIdentity
  );
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('showLabels')?.addEventListener('change', (e) => {
    labelsVisible = e.target.checked;
    if (!g) return;
    g.select('.labels').style('display', labelsVisible ? null : 'none');
    drawLabels();
  });
});

function truncate(str, n) {
  if (!str) return '';
  return str.length > n ? str.slice(0, n) + '...' : str;
}
