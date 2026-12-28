import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import QRCode from 'qrcode'

// Module-level QR data-URL cache eliminates redundant canvas QR generation on re-renders
const qrDataUrlCache = new Map<string, string>()
import { applyTextTransform, resolvePlaceholders, SAMPLE_PLACEHOLDER_DATA } from '@/lib/templatePresets'
import { KsgCrest } from '@/components/ui/SharedUI'
import type {
  BorderStyle,
  CanvasElement,
  CertificatePlaceholderData,
  CertificateTemplate,
  FontFamily,
} from '@/types'

interface CertificateCanvasProps {
  template: Pick<
    CertificateTemplate,
    | 'width_pt'
    | 'height_pt'
    | 'background_color'
    | 'background_image_url'
    | 'border_style'
    | 'primary_color'
    | 'secondary_color'
    | 'accent_color'
    | 'design_config'
  >
  data?: Partial<CertificatePlaceholderData>
  showRawPlaceholders?: boolean
  institutionLogoUrl?: string | null
  signatureUrl?: string | null
  verificationUrl?: string
  qrEnabled?: boolean
  zoom?: number
  interactive?: boolean
  snapToGrid?: boolean
  selectedElementId?: string | null
  onSelectElement?: (id: string | null) => void
  onUpdateElement?: (id: string, patch: Partial<CanvasElement>, commitHistory?: boolean) => void
}

function fontFamilyCss(family?: FontFamily): string {
  if (family === 'Helvetica') return '"Inter", "Helvetica Neue", Helvetica, Arial, sans-serif'
  if (family === 'Courier') return '"Courier New", Courier, monospace'
  return '"EB Garamond", "Times New Roman", Times, Georgia, serif'
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

function BorderOverlay({
  width,
  height,
  borderStyle,
  margin,
  primaryColor,
  secondaryColor,
  accentColor,
}: {
  width: number
  height: number
  borderStyle: BorderStyle
  margin: number
  primaryColor: string
  secondaryColor: string
  accentColor: string
}) {
  if (borderStyle === 'none') return null
  const m = Math.max(10, Math.min(60, margin || 24))

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute inset-0"
    >
      {borderStyle === 'minimal-frame' ? (
        <rect
          x={m}
          y={m}
          width={width - m * 2}
          height={height - m * 2}
          fill="none"
          stroke={primaryColor}
          strokeWidth={1.5}
        />
      ) : null}

      {borderStyle === 'classic-double' ? (
        <>
          <rect
            x={m}
            y={m}
            width={width - m * 2}
            height={height - m * 2}
            fill="none"
            stroke={primaryColor}
            strokeWidth={3.5}
          />
          <rect
            x={m + 7}
            y={m + 7}
            width={width - (m + 7) * 2}
            height={height - (m + 7) * 2}
            fill="none"
            stroke={accentColor}
            strokeWidth={1.25}
          />
        </>
      ) : null}

      {borderStyle === 'modern-accent' ? (
        <>
          <rect
            x={m}
            y={m}
            width={width - m * 2}
            height={height - m * 2}
            fill="none"
            stroke={primaryColor}
            strokeWidth={1.5}
          />
          <rect x={m} y={m} width={width - m * 2} height={4} fill={primaryColor} />
          <rect x={m} y={height - m - 4} width={width - m * 2} height={4} fill={accentColor} />
        </>
      ) : null}

      {borderStyle === 'ornate-gold' ? (
        <>
          <rect
            x={m}
            y={m}
            width={width - m * 2}
            height={height - m * 2}
            fill="none"
            stroke={primaryColor}
            strokeWidth={4}
          />
          <rect
            x={m + 7}
            y={m + 7}
            width={width - (m + 7) * 2}
            height={height - (m + 7) * 2}
            fill="none"
            stroke={accentColor}
            strokeWidth={1.6}
          />
          <rect
            x={m + 12}
            y={m + 12}
            width={width - (m + 12) * 2}
            height={height - (m + 12) * 2}
            fill="none"
            stroke={secondaryColor}
            strokeWidth={0.6}
          />
          {[
            { x: m + 12, y: m + 12, dx: 1, dy: 1 },
            { x: width - m - 12, y: m + 12, dx: -1, dy: 1 },
            { x: m + 12, y: height - m - 12, dx: 1, dy: -1 },
            { x: width - m - 12, y: height - m - 12, dx: -1, dy: -1 },
          ].map((c, idx) => (
            <g key={idx}>
              <line
                x1={c.x}
                y1={c.y + c.dy * 18}
                x2={c.x + c.dx * 18}
                y2={c.y + c.dy * 18}
                stroke={accentColor}
                strokeWidth={1.5}
              />
              <line
                x1={c.x + c.dx * 18}
                y1={c.y}
                x2={c.x + c.dx * 18}
                y2={c.y + c.dy * 18}
                stroke={accentColor}
                strokeWidth={1.5}
              />
              <rect
                x={c.dx > 0 ? c.x + 3 : c.x - 11}
                y={c.dy > 0 ? c.y + 3 : c.y - 11}
                width={8}
                height={8}
                fill={accentColor}
              />
            </g>
          ))}
        </>
      ) : null}
    </svg>
  )
}

function SealEmblem({ el }: { el: CanvasElement }) {
  const size = Math.min(el.width, el.height)
  const gold = el.color || '#C59B27'
  const secondary = el.secondaryColor || '#0F4C2E'
  const words = (el.text || 'KSG EMBU').toUpperCase().split(/\s+/).slice(0, 2)
  const dots = Array.from({ length: 16 }, (_, i) => {
    const angle = (i / 16) * Math.PI * 2
    return {
      cx: 50 + Math.cos(angle) * 44,
      cy: 50 + Math.sin(angle) * 44,
    }
  })

  return (
    <div className="flex h-full w-full items-center justify-center">
      <svg width={size} height={size} viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="47" fill="none" stroke={gold} strokeWidth="2.5" />
        <circle cx="50" cy="50" r="41" fill={gold} fillOpacity="0.14" stroke={gold} strokeWidth="1.2" />
        <circle cx="50" cy="50" r="33" fill="none" stroke={secondary} strokeWidth="1.5" />
        {dots.map((d, i) => (
          <circle key={i} cx={d.cx} cy={d.cy} r="1.5" fill={gold} />
        ))}
        {words.length === 2 ? (
          <>
            <text
              x="50"
              y="47"
              textAnchor="middle"
              fill={secondary}
              fontSize="11"
              fontWeight="700"
              fontFamily="Inter, Helvetica, sans-serif"
            >
              {words[0]}
            </text>
            <text
              x="50"
              y="60"
              textAnchor="middle"
              fill={secondary}
              fontSize="11"
              fontWeight="700"
              fontFamily="Inter, Helvetica, sans-serif"
            >
              {words[1]}
            </text>
          </>
        ) : (
          <text
            x="50"
            y="54"
            textAnchor="middle"
            fill={secondary}
            fontSize="11"
            fontWeight="700"
            fontFamily="Inter, Helvetica, sans-serif"
          >
            {words[0] || 'KSG'}
          </text>
        )}
      </svg>
    </div>
  )
}

export const CertificateCanvas = memo(function CertificateCanvas({
  template,
  data,
  showRawPlaceholders = false,
  institutionLogoUrl,
  signatureUrl,
  verificationUrl,
  qrEnabled = true,
  zoom = 1,
  interactive = false,
  snapToGrid = true,
  selectedElementId = null,
  onSelectElement,
  onUpdateElement,
}: CertificateCanvasProps) {
  const width = Number(template.width_pt) || 841.89
  const height = Number(template.height_pt) || 595.28
  const mergedData: CertificatePlaceholderData = { ...SAMPLE_PLACEHOLDER_DATA, ...data }

  const [qrPreviewUrl, setQrPreviewUrl] = useState<string>('')
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null)
  const [snapGuideY, setSnapGuideY] = useState<number | null>(null)

  const interactionRef = useRef<{
    mode: 'drag' | 'resize'
    handle?: ResizeHandle
    elId: string
    startClientX: number
    startClientY: number
    origX: number
    origY: number
    origW: number
    origH: number
  } | null>(null)

  const effectiveVerifyUrl =
    verificationUrl || `${window.location.origin}/verify/${encodeURIComponent(mergedData.certificate_number)}`

  useEffect(() => {
    if (!qrEnabled) {
      setQrPreviewUrl('')
      return
    }
    const cached = qrDataUrlCache.get(effectiveVerifyUrl)
    if (cached) {
      setQrPreviewUrl(cached)
      return
    }
    let cancelled = false
    QRCode.toDataURL(effectiveVerifyUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0B3A22', light: '#FFFFFF' },
    })
      .then((url) => {
        if (qrDataUrlCache.size > 200) {
          const firstKey = qrDataUrlCache.keys().next().value
          if (firstKey) qrDataUrlCache.delete(firstKey)
        }
        qrDataUrlCache.set(effectiveVerifyUrl, url)
        if (!cancelled) setQrPreviewUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [effectiveVerifyUrl, qrEnabled])

  useEffect(() => {
    if (!interactive) return

    const handlePointerMove = (e: PointerEvent) => {
      const state = interactionRef.current
      if (!state || !onUpdateElement) return

      const dx = (e.clientX - state.startClientX) / zoom
      const dy = (e.clientY - state.startClientY) / zoom
      const grid = snapToGrid ? 4 : 1
      const snap = (v: number) => Math.round(v / grid) * grid

      if (state.mode === 'drag') {
        let nextX = snap(state.origX + dx)
        let nextY = snap(state.origY + dy)

        // Horizontal and vertical center snapping
        const elCenterX = nextX + state.origW / 2
        const elCenterY = nextY + state.origH / 2
        if (Math.abs(elCenterX - width / 2) <= 7) {
          nextX = Math.round(width / 2 - state.origW / 2)
          setSnapGuideX(width / 2)
        } else {
          setSnapGuideX(null)
        }
        if (Math.abs(elCenterY - height / 2) <= 7) {
          nextY = Math.round(height / 2 - state.origH / 2)
          setSnapGuideY(height / 2)
        } else {
          setSnapGuideY(null)
        }

        nextX = Math.max(0, Math.min(width - Math.min(20, state.origW), nextX))
        nextY = Math.max(0, Math.min(height - Math.min(10, state.origH), nextY))
        onUpdateElement(state.elId, { x: nextX, y: nextY }, false)
      } else if (state.mode === 'resize' && state.handle) {
        let nextX = state.origX
        let nextY = state.origY
        let nextW = state.origW
        let nextH = state.origH
        const minW = 16
        const minH = 2

        if (state.handle.includes('e')) {
          nextW = Math.max(minW, snap(state.origW + dx))
        }
        if (state.handle.includes('s')) {
          nextH = Math.max(minH, snap(state.origH + dy))
        }
        if (state.handle.includes('w')) {
          const proposedX = snap(state.origX + dx)
          const diff = state.origX - proposedX
          if (state.origW + diff >= minW) {
            nextX = Math.max(0, proposedX)
            nextW = state.origW + (state.origX - nextX)
          }
        }
        if (state.handle.includes('n')) {
          const proposedY = snap(state.origY + dy)
          const diff = state.origY - proposedY
          if (state.origH + diff >= minH) {
            nextY = Math.max(0, proposedY)
            nextH = state.origH + (state.origY - nextY)
          }
        }

        onUpdateElement(state.elId, { x: nextX, y: nextY, width: nextW, height: nextH }, false)
      }
    }

    const handlePointerUp = () => {
      if (interactionRef.current && onUpdateElement) {
        // Commit final move/resize into undo stack
        onUpdateElement(interactionRef.current.elId, {}, true)
      }
      interactionRef.current = null
      setSnapGuideX(null)
      setSnapGuideY(null)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [interactive, zoom, snapToGrid, width, height, onUpdateElement])

  const startDrag = (e: ReactPointerEvent, el: CanvasElement) => {
    if (!interactive) return
    e.stopPropagation()
    onSelectElement?.(el.id)
    if (el.locked) return
    interactionRef.current = {
      mode: 'drag',
      elId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
    }
  }

  const startResize = (e: ReactPointerEvent, el: CanvasElement, handle: ResizeHandle) => {
    if (!interactive || el.locked) return
    e.stopPropagation()
    interactionRef.current = {
      mode: 'resize',
      handle,
      elId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
    }
  }

  const handles: Array<{ id: ResizeHandle; cls: string }> = [
    { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
    { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
    { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
    { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
    { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
    { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
  ]

  return (
    <div
      style={{
        width: width * zoom,
        height: height * zoom,
      }}
      className="relative shrink-0 overflow-hidden rounded-xs shadow-xl ring-1 ring-slate-900/10"
    >
      <div
        onPointerDown={() => interactive && onSelectElement?.(null)}
        style={{
          width,
          height,
          transform: `scale(${zoom})`,
          transformOrigin: 'top left',
          backgroundColor: template.background_color || '#FDFBF5',
        }}
        className="relative select-none overflow-hidden"
      >
        {/* Uploaded Background Image */}
        {template.background_image_url ? (
          <img
            src={template.background_image_url}
            alt="Certificate Background"
            draggable={false}
            style={{ opacity: template.design_config?.backgroundOpacity ?? 1 }}
            className="pointer-events-none absolute inset-0 h-full w-full object-fill"
          />
        ) : null}

        {/* Institutional Border */}
        <BorderOverlay
          width={width}
          height={height}
          borderStyle={template.border_style || 'ornate-gold'}
          margin={template.design_config?.borderMargin ?? 26}
          primaryColor={template.primary_color || '#0F4C2E'}
          secondaryColor={template.secondary_color || '#2E8B5D'}
          accentColor={template.accent_color || '#C59B27'}
        />

        {/* Snap Alignment Guides */}
        {interactive && snapGuideX !== null ? (
          <div
            style={{ left: snapGuideX }}
            className="pointer-events-none absolute inset-y-0 z-40 w-px border-l border-dashed border-ksg-gold-600"
          />
        ) : null}
        {interactive && snapGuideY !== null ? (
          <div
            style={{ top: snapGuideY }}
            className="pointer-events-none absolute inset-x-0 z-40 h-px border-t border-dashed border-ksg-gold-600"
          />
        ) : null}

        {/* Canvas Elements */}
        {(template.design_config?.elements || []).map((el) => {
          const isSelected = interactive && selectedElementId === el.id
          const textDisplay =
            el.type === 'text'
              ? applyTextTransform(
                  showRawPlaceholders ? el.text || '' : resolvePlaceholders(el.text, mergedData),
                  el.textTransform
                )
              : ''

          return (
            <div
              key={el.id}
              onPointerDown={(e) => startDrag(e, el)}
              style={{
                left: el.x,
                top: el.y,
                width: el.width,
                height: el.height,
                opacity: el.opacity ?? 1,
              }}
              className={`absolute ${
                interactive
                  ? el.locked
                    ? el.type === 'rect' && !isSelected
                      ? 'pointer-events-none'
                      : 'cursor-not-allowed'
                    : 'cursor-move'
                  : 'pointer-events-none'
              } ${
                isSelected
                  ? 'z-30 ring-2 ring-ksg-green-700 ring-offset-1'
                  : interactive
                    ? 'hover:ring-1 hover:ring-ksg-gold-500/80'
                    : ''
              }`}
            >
              {el.type === 'rect' ? (
                <div
                  style={{
                    backgroundColor: el.fillColor || 'transparent',
                    borderColor: el.borderColor || '#C59B27',
                    borderWidth: el.borderWidth || 0,
                    borderStyle: 'solid',
                  }}
                  className="h-full w-full"
                />
              ) : null}

              {el.type === 'divider' ? (
                <div
                  style={{
                    backgroundColor: el.color || '#C59B27',
                    height: Math.max(1, el.height),
                  }}
                  className="w-full"
                />
              ) : null}

              {el.type === 'seal' ? <SealEmblem el={el} /> : null}

              {el.type === 'logo' ? (
                <div className="flex h-full w-full items-center justify-center">
                  {institutionLogoUrl ? (
                    <img
                      src={institutionLogoUrl}
                      alt="Institution Logo"
                      draggable={false}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <KsgCrest className="h-full w-full" />
                  )}
                </div>
              ) : null}

              {el.type === 'signature' ? (
                <div className="flex h-full w-full items-center justify-center">
                  {signatureUrl ? (
                    <img
                      src={signatureUrl}
                      alt="Authorized Signature"
                      draggable={false}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : interactive ? (
                    <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300/80 bg-white/40 px-2 text-center font-serif text-xs italic text-slate-500">
                      Signature Slot
                    </div>
                  ) : null}
                </div>
              ) : null}

              {el.type === 'image' ? (
                <div className="flex h-full w-full items-center justify-center">
                  {el.imageUrl ? (
                      <img
                        src={el.imageUrl}
                        alt={el.label}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="max-h-full max-w-full object-contain"
                      />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-[10px] text-slate-400">
                      Upload Image
                    </div>
                  )}
                </div>
              ) : null}

              {el.type === 'qr' ? (
                qrEnabled ? (
                  <div className="flex h-full w-full items-center justify-center">
                    <div
                      style={{
                        width: Math.min(el.width, el.height),
                        height: Math.min(el.width, el.height),
                      }}
                      className="border border-ksg-gold-500 bg-white p-0.5"
                    >
                      {qrPreviewUrl ? (
                        <img
                          src={qrPreviewUrl}
                          alt="QR Verification Code"
                          draggable={false}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-slate-100 text-[9px] font-bold text-slate-500">
                          QR
                        </div>
                      )}
                    </div>
                  </div>
                ) : null
              ) : null}

              {el.type === 'text' ? (
                <div
                  style={{
                    fontFamily: fontFamilyCss(el.fontFamily),
                    fontSize: el.fontSize || 14,
                    fontWeight: el.fontWeight || 'normal',
                    fontStyle: el.fontStyle || 'normal',
                    color: el.color || '#0F4C2E',
                    textAlign: el.align || 'center',
                    letterSpacing: el.letterSpacing ? `${el.letterSpacing}px` : undefined,
                    lineHeight: el.lineHeight || 1.25,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                  className="h-full w-full overflow-visible"
                >
                  {textDisplay}
                </div>
              ) : null}

              {/* Resize Handles */}
              {isSelected && !el.locked
                ? handles.map((h) => (
                    <span
                      key={h.id}
                      onPointerDown={(e) => startResize(e, el, h.id)}
                      className={`absolute h-3 w-3 rounded-full border-2 border-ksg-green-800 bg-white shadow-xs ${h.cls}`}
                    />
                  ))
                : null}
            </div>
          )
        })}
      </div>
    </div>
  )
})
