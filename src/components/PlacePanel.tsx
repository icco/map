import { X } from "lucide-react"
import Image from "next/image"
import type { RefObject } from "react"

import { formatVisit, formatYears, whoLabels } from "@/lib/format"
import type { Place } from "@/lib/places"

export type MapPlace = Omit<Place, "coordinates"> & { x: number; y: number }

export function PlacePanel({
  place,
  onClose,
  headingRef,
}: {
  place: MapPlace
  onClose: () => void
  headingRef: RefObject<HTMLHeadingElement | null>
}) {
  return (
    <aside
      aria-label={`About ${place.city}`}
      data-testid="place-panel"
      data-panel
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[55dvh] flex-col overflow-hidden rounded-t-2xl bg-base-100 shadow-2xl ring-1 ring-base-content/5 md:absolute md:top-3 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100%-8.25rem)] md:w-80 md:rounded-box md:shadow-xl lg:w-96"
    >
      <figure className="relative h-[min(9rem,20dvh)] shrink-0 bg-base-300 md:h-[min(11.25rem,22dvh)] lg:h-[min(13.5rem,22dvh)]">
        <Image
          src={place.photo}
          alt={`Photo of ${place.city}`}
          fill
          unoptimized
          sizes="(min-width: 768px) 384px, 100vw"
          className="object-cover"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="btn absolute top-2 right-2 btn-circle border-0 bg-base-100/85 shadow-sm backdrop-blur btn-sm"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
        {place.photoCredit && (
          <figcaption className="absolute right-0 bottom-0 max-w-full truncate rounded-tl-md bg-black/55 px-2 py-0.5 text-[11px] text-white/90">
            Photo:{" "}
            {place.photoSource ? (
              <a
                href={place.photoSource}
                rel="noreferrer"
                className="underline decoration-white/50 hover:decoration-white"
              >
                {place.photoCredit}
              </a>
            ) : (
              place.photoCredit
            )}
          </figcaption>
        )}
      </figure>
      <header className="shrink-0 px-4 pt-3 pb-2 md:px-5">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-xl leading-tight font-semibold outline-none"
        >
          {place.city}
        </h2>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-base-content/70">
          <svg viewBox="-8 -8 16 16" className="size-3" aria-hidden="true">
            <g className="place-dot" data-kind={place.kind}>
              <circle r={5.5} strokeWidth={1.5} />
            </g>
          </svg>
          <span className="capitalize">{place.kind}</span>
          <span aria-hidden="true">·</span>
          <span data-testid="place-year">{formatYears(place)}</span>
        </p>
      </header>
      <div
        data-testid="place-description"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4 md:px-5 md:pb-5"
      >
        {place.description.split(/\n{2,}/).map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <table data-testid="place-visits" className="w-full text-sm">
          <caption className="pb-1 text-left font-semibold">Visits</caption>
          <tbody>
            {place.visits.map((visit) => (
              <tr
                key={`${visit.year}-${visit.endYear}-${visit.who}`}
                className="border-t border-base-content/10"
              >
                <td className="py-1.5 tabular-nums">{formatVisit(visit)}</td>
                <td className="py-1.5 text-right">
                  <span className="rounded-full bg-base-200 px-2 py-0.5 text-xs text-base-content/80">
                    {whoLabels[visit.who]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </aside>
  )
}
