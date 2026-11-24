interface ViewerBounds { left: number; top: number; right: number; bottom: number; width: number; height: number }
interface Point { x: number; y: number }
interface ZoomAnchorOptions { anchorX:number; anchorY:number; centerX:number; centerY:number; currentZoom:number; nextZoom:number; panX:number; panY:number; imageWidth:number; imageHeight:number; viewportWidth:number; viewportHeight:number }
interface PanState { x:number; y:number; maxX:number; maxY:number; canPan:boolean }

function finite(value: number | null | undefined): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function clamp(value: number, min: number, max: number): number {
    const result = Math.max(min, Math.min(max, finite(value)));
    return result === 0 ? 0 : result;
  }

  function panLimits(imageWidth:number, imageHeight:number, viewportWidth:number, viewportHeight:number): {x:number;y:number} {
    return {
      x: Math.max(0, (finite(imageWidth) - Math.max(0, finite(viewportWidth))) / 2),
      y: Math.max(0, (finite(imageHeight) - Math.max(0, finite(viewportHeight))) / 2),
    };
  }

  function clampPan(panX:number, panY:number, imageWidth:number, imageHeight:number, viewportWidth:number, viewportHeight:number): PanState {
    const limits = panLimits(imageWidth, imageHeight, viewportWidth, viewportHeight);
    return {
      x: clamp(panX, -limits.x, limits.x),
      y: clamp(panY, -limits.y, limits.y),
      maxX: limits.x,
      maxY: limits.y,
      canPan: limits.x > 0.5 || limits.y > 0.5,
    };
  }

  function preserveZoomAnchor(options: ZoomAnchorOptions): PanState {
    const currentZoom = Math.max(0.01, finite(options.currentZoom) || 1);
    const nextZoom = Math.max(0.01, finite(options.nextZoom) || 1);
    const anchorX = finite(options.anchorX);
    const anchorY = finite(options.anchorY);
    const centerX = finite(options.centerX);
    const centerY = finite(options.centerY);
    const panX = finite(options.panX);
    const panY = finite(options.panY);

    const imageOffsetX = (anchorX - centerX - panX) / currentZoom;
    const imageOffsetY = (anchorY - centerY - panY) / currentZoom;
    const nextPanX = anchorX - centerX - imageOffsetX * nextZoom;
    const nextPanY = anchorY - centerY - imageOffsetY * nextZoom;

    return clampPan(
      nextPanX,
      nextPanY,
      finite(options.imageWidth) * nextZoom,
      finite(options.imageHeight) * nextZoom,
      options.viewportWidth,
      options.viewportHeight,
    );
  }

  function containsPoint(bounds: ViewerBounds | null, point: Point | null): boolean {
    return Boolean(bounds && point &&
      finite(bounds.width) > 0 && finite(bounds.height) > 0 &&
      finite(point.x) >= finite(bounds.left) && finite(point.x) <= finite(bounds.right) &&
      finite(point.y) >= finite(bounds.top) && finite(point.y) <= finite(bounds.bottom));
  }

  function navigationSide(viewerBounds: ViewerBounds, point: Point, blockedBounds: ViewerBounds | null = null): "" | "previous" | "next" {
    if (!containsPoint(viewerBounds, point) || containsPoint(blockedBounds, point)) return "";
    const position = (finite(point.x) - finite(viewerBounds.left)) / finite(viewerBounds.width);
    if (position <= 0.2) return "previous";
    if (position >= 0.8) return "next";
    return "";
  }
export { clampPan, navigationSide, panLimits, preserveZoomAnchor };
