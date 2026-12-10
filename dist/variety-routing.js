// Route through the gaps between whole rows and columns. A path can touch
// its endpoint cards, but every turn stays outside the card rectangles.
export function routeFamilyLinks(boxes, edges, bounds) {
  const values = [...boxes.values()];
  if (!edges.length) return [];

  function gutters(start, end, lower, upper) {
    const intervals = values.map(box => [box[start], box[end]]).sort((a,b) => a[0] - b[0]);
    const gaps = [];
    let last = lower;
    for (const [lo, hi] of intervals) {
      if (lo - last >= 9) gaps.push([last, lo]);
      last = Math.max(last, hi);
    }
    if (upper - last >= 9) gaps.push([last, upper]);
    return gaps;
  }

  const tracks = ([lo,hi]) => {
    const size = hi - lo;
    return (size > 34 ? [.16,.33,.5,.67,.84] : size > 17 ? [.25,.5,.75] : [.5])
      .map(fraction => lo + 4 + (size - 8) * fraction);
  };
  const xGaps = gutters("left", "right", 0, bounds.width);
  const yTracks = gutters("top", "bottom", bounds.top, bounds.height).flatMap(tracks);
  const ports = new Map([...boxes.keys()].map(id => [id, []]));
  edges.forEach(({from,to}, index) => {
    ports.get(from).push(index);
    ports.get(to).push(index);
  });
  const portY = (id, index) => {
    const box = boxes.get(id), refs = ports.get(id);
    return box.y + (refs.indexOf(index) - (refs.length - 1) / 2) * Math.min(7, 31 / refs.length);
  };

  function sides(box) {
    const left = xGaps.find(([,hi]) => hi === box.left);
    const right = xGaps.find(([lo]) => lo === box.right);
    return [[box.left, -1, left], [box.right, 1, right]].filter(([, , gap]) => gap);
  }

  function segmentsOf(points) {
    const segments = [];
    for (let i = 1; i < points.length; i++) {
      const [x,y] = points[i-1], [xx,yy] = points[i];
      if (x === xx && y === yy) continue;
      const vertical = x === xx;
      const [lo,hi] = vertical ? [Math.min(y,yy),Math.max(y,yy)] : [Math.min(x,xx),Math.max(x,xx)];
      segments.push({ vertical, at:vertical ? x : y, lo, hi });
    }
    return segments;
  }

  const occupied = [];
  function cost(segments) {
    let score = segments.length * 9;
    for (const segment of segments) {
      score += segment.hi - segment.lo;
      for (const used of occupied) {
        if (segment.vertical === used.vertical) {
          if (Math.abs(segment.at - used.at) >= 3) continue;
          const overlap = Math.min(segment.hi,used.hi) - Math.max(segment.lo,used.lo);
          if (overlap > 0) score += 65 + overlap * 2;
        } else if (segment.lo < used.at && used.at < segment.hi && used.lo < segment.at && segment.at < used.hi) {
          score += 80;
        }
      }
    }
    return score;
  }

  return edges.map(({from,to}, index) => {
    const a = boxes.get(from), b = boxes.get(to);
    const y1 = portY(from,index), y2 = portY(to,index);
    let best, bestSegments, bestScore = Infinity;
    function consider(points) {
      const segments = segmentsOf(points);
      const score = cost(segments);
      if (score >= bestScore) return;
      best = points;
      bestSegments = segments;
      bestScore = score;
    }
    for (const [start,,firstGap] of sides(a)) {
      for (const [end,direction,secondGap] of sides(b)) {
        const finish = end + 2 * direction;
        for (const x1 of tracks(firstGap)) {
          if (firstGap === secondGap) {
            consider([[start,y1],[x1,y1],[x1,y2],[finish,y2]]);
            continue;
          }
          for (const x2 of tracks(secondGap)) {
            for (const y of yTracks) consider([[start,y1],[x1,y1],[x1,y],[x2,y],[x2,y2],[finish,y2]]);
          }
        }
      }
    }
    occupied.push(...bestSegments);
    return best;
  });
}

export function roundedFamilyPath(points) {
  const visible = points.filter(([x,y], i) => !i || x !== points[i-1][0] || y !== points[i-1][1]);
  const toward = ([x,y],[xx,yy], amount) => [x + Math.sign(xx-x)*amount,y + Math.sign(yy-y)*amount];
  const distance = ([x,y],[xx,yy]) => Math.abs(x-xx) + Math.abs(y-yy);
  const corners = visible.slice(1,-1).map((current,i) => {
    const previous = visible[i], next = visible[i+2];
    const radius = Math.min(4, distance(current,previous)/2, distance(current,next)/2);
    return `L${toward(current,previous,radius)} Q${current} ${toward(current,next,radius)}`;
  });
  return `M${visible[0]} ${corners.join(" ")} L${visible.at(-1)}`;
}
