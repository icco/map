"use client"

import { select } from "d3-selection"
import {
  zoom,
  type ZoomBehavior,
  zoomIdentity,
  type ZoomTransform,
  zoomTransform,
} from "d3-zoom"
import { Minus, Plus, RefreshCw } from "lucide-react"
import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"

import { type MapPlace, PlacePanel } from "@/components/PlacePanel"
import { formatYears, whoLabels } from "@/lib/format"
import type { Who } from "@/lib/places"

const MAX_ZOOM = 48
const MAX_FIT_ZOOM = 6
const FOCUS_ZOOM = 10
const HIT_RADIUS = 14
const FIT_PADDING = 0.85
const CORE_SHARE = 0.95
const radius = { lived: 6, visited: 4.5 } as const

const filters = [
  { value: "all", label: "Everyone" },
  { value: "both", label: whoLabels.both },
  { value: "nat", label: "Nat alone" },
  { value: "mel", label: "Mel alone" },
] as const satisfies { value: Who | "all"; label: string }[]

const legend = [
  { kind: "lived", label: "Lived" },
  { kind: "visited", label: "Visited" },
] as const

// Ignore the few far-flung places so they don't shrink everything else.
function corePlaces(places: MapPlace[], maxWidth: number) {
  const sorted = places.toSorted((a, b) => a.x - b.x)
  const need = Math.ceil(sorted.length * CORE_SHARE)
  let limit = maxWidth
  for (let i = 0; i + need <= sorted.length; i++)
    limit = Math.min(limit, sorted[i + need - 1].x - sorted[i].x)
  let [start, end] = [0, 0]
  for (let i = 0, j = 0; i < sorted.length; i++) {
    j = Math.max(j, i)
    while (j + 1 < sorted.length && sorted[j + 1].x - sorted[i].x <= limit) j++
    if (j - i > end - start) [start, end] = [i, j]
  }
  return sorted.slice(start, end + 1)
}

function setPlaceParam(id: string | null) {
  const url = new URL(window.location.href)
  if (id) url.searchParams.set("place", id)
  else url.searchParams.delete("place")
  window.history.replaceState(window.history.state, "", url)
}

export function PlaceMap({
  title,
  places: allPlaces,
  width,
  height,
  spherePath,
  graticulePath,
}: {
  title: string
  places: MapPlace[]
  width: number
  height: number
  spherePath: string
  graticulePath: string
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null)
  const homeRef = useRef<ZoomTransform>(zoomIdentity)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLElement | SVGElement | null>(null)
  const [transform, setTransform] = useState({ k: 1, x: 0, y: 0 })
  // Screen pixels per viewBox unit before zooming.
  const [scale, setScale] = useState(0.8)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [who, setWho] = useState<Who | "all">("all")
  const places = useMemo(
    () =>
      who === "all"
        ? allPlaces
        : allPlaces.filter((place) =>
            place.visits.some((visit) => visit.who === who)
          ),
    [allPlaces, who]
  )
  const countries = useMemo(
    () => new Set(places.map((place) => place.country)).size,
    [places]
  )
  const selected = places.find((place) => place.id === selectedId) ?? null
  const labeled = places.find((place) => place.id === (hoveredId ?? selectedId))

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, MAX_ZOOM])
      .translateExtent([
        [0, 0],
        [width, height],
      ])
      .filter((event: Event) =>
        event instanceof WheelEvent
          ? event.ctrlKey || event.metaKey
          : !(event instanceof MouseEvent) || !event.button
      )
      .on("zoom", ({ transform: next }) =>
        setTransform({ k: next.k, x: next.x, y: next.y })
      )
    zoomRef.current = behavior
    const selection = select(svg).call(behavior)

    let pxPerUnit = 1
    // Pinch and ctrl+scroll zoom through d3; plain scrolling and trackpad swipes pan.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const page = event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      const line = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      const unit = pxPerUnit * zoomTransform(svg).k
      behavior.translateBy(
        selection,
        (-event.deltaX * (page ? svg.clientWidth : line)) / unit,
        (-event.deltaY * (page ? svg.clientHeight : line)) / unit
      )
    }
    svg.addEventListener("wheel", onWheel, { passive: false })

    let placed = false
    // The header's height depends on fonts and wrapping, so fill whatever is left.
    const fill = () => {
      const root = rootRef.current
      if (!root) return
      const top = root.getBoundingClientRect().top + window.scrollY
      root.style.setProperty("--map-top", `${top}px`)
    }
    // The SVG is cropped to fill its box, so tell d3 which part is visible.
    const measure = () => {
      fill()
      const box = svg.getBoundingClientRect()
      if (!box.width || !box.height) return
      const next = Math.max(box.width / width, box.height / height)
      const visibleWidth = box.width / next
      const visibleHeight = box.height / next
      const left = (width - visibleWidth) / 2
      const top = (height - visibleHeight) / 2
      behavior.extent([
        [left, top],
        [left + visibleWidth, top + visibleHeight],
      ])
      pxPerUnit = next
      setScale(next)

      // Fit below the card so it never hides a place.
      const cardBox = cardRef.current?.getBoundingClientRect()
      const covered = cardBox ? cardBox.bottom - box.top : 0
      const clearTop = top + covered / next
      const clearHeight = visibleHeight - covered / next
      const core = corePlaces(allPlaces, FIT_PADDING * visibleWidth)
      const xs = core.map((place) => place.x)
      const ys = core.map((place) => place.y)
      const [minX, maxX] = [Math.min(...xs), Math.max(...xs)]
      const [minY, maxY] = [Math.min(...ys), Math.max(...ys)]
      const k = Math.min(
        MAX_FIT_ZOOM,
        Math.max(
          1,
          FIT_PADDING *
            Math.min(
              visibleWidth / (maxX - minX || 1),
              clearHeight / (maxY - minY || 1)
            )
        )
      )
      const fitted = zoomIdentity
        .translate(left + visibleWidth / 2, clearTop + clearHeight / 2)
        .scale(k)
        .translate(-(minX + maxX) / 2, -(minY + maxY) / 2)
      homeRef.current = behavior.constrain()(
        fitted,
        [
          [left, top],
          [left + visibleWidth, top + visibleHeight],
        ],
        [
          [0, 0],
          [width, height],
        ]
      )
      if (placed) return
      placed = true
      behavior.transform(selection, homeRef.current)

      const linked = allPlaces.find(
        (place) =>
          place.id === new URLSearchParams(window.location.search).get("place")
      )
      if (!linked) return
      behavior.scaleTo(selection, FOCUS_ZOOM)
      behavior.translateTo(selection, linked.x, linked.y)
      setSelectedId(linked.id)
    }
    measure()
    void document.fonts.ready.then(fill)
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => {
      observer.disconnect()
      svg.removeEventListener("wheel", onWheel)
      selection.on(".zoom", null)
    }
  }, [width, height, allPlaces])

  const open = (id: string) => {
    const active = document.activeElement
    const element =
      active instanceof HTMLElement || active instanceof SVGElement
        ? active
        : null
    // Switching places from inside the panel keeps the original opener.
    if (element && !element.closest("[data-panel]")) openerRef.current = element
    setSelectedId(id)
    setPlaceParam(id)
  }

  const reveal = useCallback(
    (id: string) => {
      const svg = svgRef.current
      const behavior = zoomRef.current
      const matrix = svg?.getScreenCTM()
      const place = allPlaces.find((candidate) => candidate.id === id)
      const panel = rootRef.current?.querySelector("[data-panel]")
      if (!svg || !behavior || !matrix || !place || !panel) return
      const map = svg.getBoundingClientRect()
      const sheet = panel.getBoundingClientRect()
      const card = cardRef.current?.getBoundingClientRect()
      const docked = sheet.width < map.width / 2 ? "right" : "bottom"
      const clear = {
        left: map.left,
        right: docked === "right" ? sheet.left : map.right,
        top: card && card.width > map.width / 2 ? card.bottom : map.top,
        bottom: docked === "bottom" ? sheet.top : map.bottom,
      }
      const margin = 32
      const visible = () => {
        const [x, y] = zoomTransform(svg).apply([place.x, place.y])
        const dot = new DOMPoint(x, y).matrixTransform(matrix)
        const underCard =
          card &&
          dot.x > card.left - margin &&
          dot.x < card.right + margin &&
          dot.y > card.top - margin &&
          dot.y < card.bottom + margin
        return (
          !underCard &&
          dot.x > clear.left + margin &&
          dot.x < clear.right - margin &&
          dot.y > clear.top + margin &&
          dot.y < clear.bottom - margin
        )
      }
      if (visible()) return
      const target = new DOMPoint(
        (clear.left + clear.right) / 2,
        (clear.top + clear.bottom) / 2
      ).matrixTransform(matrix.inverse())
      // Near the map's edge panning stops short, so zoom in until it clears.
      for (let k = zoomTransform(svg).k; ; k = Math.min(k * 1.5, FOCUS_ZOOM)) {
        // transform() skips the pan bounds that gestures enforce, so apply them here.
        behavior.transform(
          select(svg),
          behavior.constrain()(
            zoomIdentity
              .translate(target.x, target.y)
              .scale(k)
              .translate(-place.x, -place.y),
            behavior.extent().call(svg, undefined),
            behavior.translateExtent()
          )
        )
        if (visible() || k >= FOCUS_ZOOM) return
      }
    },
    [allPlaces]
  )

  const close = useCallback(() => {
    setSelectedId(null)
    setPlaceParam(null)
    openerRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!selectedId) return
    headingRef.current?.focus({ preventScroll: true })
    reveal(selectedId)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selectedId, close, reveal])

  // Dots overlap when zoomed out, so open the one closest to the pointer.
  const selectNearest = (
    event: ReactMouseEvent<SVGGElement>,
    fallback: string
  ) => {
    const matrix = svgRef.current?.getScreenCTM()
    // Assistive technology clicks carry no pointer position.
    if (!matrix || event.detail === 0) return open(fallback)
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse()
    )
    const x = (point.x - transform.x) / transform.k
    const y = (point.y - transform.y) / transform.k
    const nearest = places.reduce((best, place) =>
      Math.hypot(place.x - x, place.y - y) < Math.hypot(best.x - x, best.y - y)
        ? place
        : best
    )
    open(nearest.id)
  }

  const zoomBy = (factor: number) => {
    if (svgRef.current && zoomRef.current)
      zoomRef.current.scaleBy(select(svgRef.current), factor)
  }

  const reset = () => {
    if (svgRef.current && zoomRef.current)
      zoomRef.current.transform(select(svgRef.current), homeRef.current)
  }

  const unit = 1 / (scale * transform.k)
  const card =
    "rounded-box bg-base-100/90 shadow-lg ring-1 ring-base-content/5 backdrop-blur"

  return (
    <div
      ref={rootRef}
      data-map
      className="relative h-[calc(100dvh-var(--map-top,5.5rem))] min-h-[420px] w-full overflow-hidden bg-[var(--map-ocean)] sm:h-[calc(100dvh-var(--map-top,6.5rem))]"
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid slice"
        role="group"
        aria-label="World map of places"
        className="absolute inset-0 block size-full cursor-grab touch-none select-none active:cursor-grabbing"
      >
        <g
          transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}
        >
          <path
            d={graticulePath}
            fill="none"
            stroke="var(--map-graticule)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <use
            href="/world.svg#land"
            fill="var(--map-land)"
            stroke="var(--map-coast)"
            strokeWidth={0.75}
            strokeLinejoin="round"
          />
          <path
            d={spherePath}
            fill="none"
            stroke="var(--map-coast)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          {places.map((place) => {
            const active = place.id === selectedId || place.id === hoveredId
            return (
              <g
                key={place.id}
                role="button"
                tabIndex={0}
                aria-label={`${place.city}, ${place.kind}, ${formatYears(place)}`}
                aria-pressed={place.id === selectedId}
                data-place={place.id}
                data-kind={place.kind}
                transform={`translate(${place.x},${place.y}) scale(${unit})`}
                className="place-dot cursor-pointer outline-none"
                onClick={(event) => selectNearest(event, place.id)}
                onPointerEnter={() => setHoveredId(place.id)}
                onPointerLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(place.id)}
                onBlur={() => setHoveredId(null)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    open(place.id)
                  }
                }}
              >
                <circle r={HIT_RADIUS} fill="transparent" />
                <circle
                  r={radius[place.kind] + (active ? 2.5 : 0)}
                  strokeWidth={1.5}
                />
              </g>
            )
          })}
          {labeled && (
            <text
              aria-hidden="true"
              transform={`translate(${labeled.x},${labeled.y}) scale(${unit})`}
              x={radius[labeled.kind] + 6}
              y={4.5}
              fill="var(--color-base-content)"
              stroke="var(--map-halo)"
              strokeWidth={4}
              strokeLinejoin="round"
              paintOrder="stroke"
              className="pointer-events-none text-[13px] font-semibold"
            >
              {labeled.city}
            </text>
          )}
        </g>
      </svg>

      <div
        ref={cardRef}
        className={`${card} absolute inset-x-3 top-3 p-3 sm:right-auto sm:w-88`}
      >
        <h1 className="sr-only">{title}</h1>
        <div className="flex items-center justify-between gap-3 px-1">
          <p aria-live="polite" className="text-sm font-medium">
            {places.length} {places.length === 1 ? "place" : "places"} in{" "}
            {countries} {countries === 1 ? "country" : "countries"}
          </p>
          <ul
            aria-label="Legend"
            className="flex gap-3 text-xs text-base-content/70"
          >
            {legend.map(({ kind, label }) => (
              <li key={kind} className="flex items-center gap-1">
                <svg
                  viewBox="-8 -8 16 16"
                  className="size-3"
                  aria-hidden="true"
                >
                  <g className="place-dot" data-kind={kind}>
                    <circle r={radius[kind]} strokeWidth={1.5} />
                  </g>
                </svg>
                {label}
              </li>
            ))}
          </ul>
        </div>
        <div
          role="group"
          aria-label="Show places by who went"
          className="mt-2.5 flex rounded-full bg-base-200 p-0.5"
        >
          {filters.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={who === value}
              data-who={value}
              onClick={() => {
                setWho(value)
                setSelectedId(null)
                setPlaceParam(null)
              }}
              className="flex-1 cursor-pointer rounded-full px-1.5 py-1 text-xs font-medium whitespace-nowrap text-base-content/70 transition-colors hover:text-base-content aria-pressed:bg-[var(--map-lived)] aria-pressed:text-base-100 sm:text-sm"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        className={`${card} absolute right-3 bottom-3 join join-vertical transition-[right] ${selected ? "md:right-[21.5rem] lg:right-[25.5rem]" : ""}`}
      >
        <button
          type="button"
          className="btn join-item btn-square border-0 btn-ghost btn-sm"
          aria-label="Zoom in"
          onClick={() => zoomBy(2)}
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn join-item btn-square border-0 btn-ghost btn-sm"
          aria-label="Zoom out"
          onClick={() => zoomBy(0.5)}
        >
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn join-item btn-square border-0 btn-ghost btn-sm"
          aria-label="Reset map"
          onClick={reset}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
        </button>
      </div>

      {selected && (
        <PlacePanel
          key={selected.id}
          place={selected}
          onClose={close}
          headingRef={headingRef}
        />
      )}
    </div>
  )
}
