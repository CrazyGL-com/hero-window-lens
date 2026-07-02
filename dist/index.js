import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useHeroAnimationFrame, useHeroAssetGate, useHeroReady, } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
/* Window Lens

   A draggable OS-style window acts as a "clear lens" over an image or video:
   inside the window the picture is crisp; everywhere outside it is run through an
   effect — pixelate, blur, black-&-white ordered dither, ASCII, or nothing. The
   source can be an image OR a video, and the processed outside region can use a
   second "custom outside" image. The processed layer is drawn full-bleed in
   WebGL; the window is a DOM overlay whose content shows the un-processed source,
   offset so it stays locked to the same cover-fit framing as the background.

   Performance: the pixels under the window are covered by the DOM lens, so the
   shader skips the expensive effect there; and for a static image the GL draw is
   gated behind a change-signature so it only re-renders when something actually
   moves (the window drifts, a param changes) — video always renders.
*/
const VERT = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform sampler2D u_img;
uniform sampler2D u_outer;
uniform sampler2D u_ascii;
uniform vec2  u_res;
uniform vec2  u_imgSize;
uniform vec2  u_outerSize;
uniform vec2  u_winMin;       // window rect in device px, top-down origin
uniform vec2  u_winMax;
uniform float u_winRadius;    // window corner radius (device px)
uniform int   u_mode;         // 0 pixelate, 1 blur, 2 dither, 3 ascii, 4 none
uniform float u_cell;         // px
uniform float u_blur;         // px
uniform float u_asciiCount;
uniform float u_hasOuter;
uniform vec3  u_fg;
uniform vec3  u_bg;

const float BAYER[16] = float[16](
	0.0, 8.0, 2.0, 10.0,
	12.0, 4.0, 14.0, 6.0,
	3.0, 11.0, 1.0, 9.0,
	15.0, 7.0, 13.0, 5.0
);
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec2 coverUV(vec2 uv, vec2 ts) {
	float ta = ts.x / max(ts.y, 1.0);
	float ca = u_res.x / max(u_res.y, 1.0);
	vec2 s = vec2(1.0);
	if (ta > ca) s.x = ca / ta; else s.y = ta / ca;
	return (uv - 0.5) * s + 0.5;
}
// the source for the OUTSIDE region: the custom outside image if supplied, else
// the main image/video. The inside (DOM lens) always shows the main source.
vec3 srcAt(vec2 uv) {
	if (u_hasOuter > 0.5) return texture(u_outer, coverUV(uv, u_outerSize)).rgb;
	return texture(u_img, coverUV(uv, u_imgSize)).rgb;
}

void main() {
	vec2 uv = vec2(gl_FragCoord.x / u_res.x, 1.0 - gl_FragCoord.y / u_res.y);
	vec2 pix = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);   // top-down px

	// the window (chrome + content) fully covers this ROUNDED rect with the sharp
	// DOM lens, so don't waste the effect here — output the cheap sharp main
	// sample. Using a rounded-rect test (not a plain box) keeps the processed
	// effect in the corner triangles so it doesn't peek out at the rounded corners.
	vec2 wc = (u_winMin + u_winMax) * 0.5;
	vec2 wh = (u_winMax - u_winMin) * 0.5;
	vec2 wq = abs(pix - wc) - wh + u_winRadius;
	float wd = length(max(wq, 0.0)) + min(max(wq.x, wq.y), 0.0) - u_winRadius;
	if (wd <= 0.0) {
		fragColor = vec4(texture(u_img, coverUV(uv, u_imgSize)).rgb, 1.0); return;
	}

	vec3 col;
	if (u_mode == 4) {
		col = srcAt(uv);                                   // none — sharp
	} else if (u_mode == 1) {
		vec3 acc = vec3(0.0); float wsum = 0.0;
		for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) {
			vec2 off = vec2(float(i), float(j)) * (u_blur / 3.0) / u_res;
			acc += srcAt(uv + off); wsum += 1.0;
		}
		col = acc / wsum;
	} else {
		vec2 cellId = floor(pix / u_cell);
		vec2 cellCenter = (cellId + 0.5) * u_cell;
		vec2 cuv = vec2(cellCenter.x / u_res.x, cellCenter.y / u_res.y);
		vec3 cc = srcAt(cuv);
		if (u_mode == 0) {
			col = cc;                                        // pixelate
		} else if (u_mode == 2) {
			int bx = int(mod(cellId.x, 4.0)); int by = int(mod(cellId.y, 4.0));
			float thr = (BAYER[by * 4 + bx] + 0.5) / 16.0;
			col = mix(u_bg, u_fg, step(thr, luma(cc)));      // b/w ordered dither
		} else {
			float L = luma(cc);
			float idx = floor(clamp(L, 0.0, 0.999) * u_asciiCount);
			vec2 inCell = fract(pix / u_cell);
			float gx = (idx + inCell.x) / u_asciiCount;
			float g = texture(u_ascii, vec2(gx, inCell.y)).r;
			col = mix(u_bg, u_fg, g);                         // ascii
		}
	}
	fragColor = vec4(col, 1.0);
}`;
function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error('[window-lens]', gl.getShaderInfoLog(s));
        return null;
    }
    return s;
}
function link(gl, vs, fs) {
    const v = compile(gl, gl.VERTEX_SHADER, vs), f = compile(gl, gl.FRAGMENT_SHADER, fs);
    if (!v || !f)
        return null;
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.error('[window-lens] link', gl.getProgramInfoLog(p));
        return null;
    }
    return p;
}
function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '').trim();
    const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0').slice(0, 6);
    const n = Number.parseInt(f, 16);
    if (!Number.isFinite(n))
        return [0, 0, 0];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, Number.isFinite(v) ? v : a)); }
// the source field accepts images and videos interchangeably — detect by extension
function isVideoSrc(src) { return /\.(mp4|webm|mov|ogv|ogg|m4v)(\?|#|$)/i.test(String(src || '')); }
const MODES = { pixelate: 0, blur: 1, dither: 2, ascii: 3, none: 4 };
function buildAsciiAtlas(chars, cellPx) {
    const n = Math.max(1, chars.length);
    const cv = document.createElement('canvas');
    cv.width = n * cellPx;
    cv.height = cellPx;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.floor(cellPx * 0.92)}px ui-monospace, "SFMono-Regular", Menlo, monospace`;
    for (let i = 0; i < n; i++)
        ctx.fillText(chars[i], i * cellPx + cellPx / 2, cellPx / 2 + 1);
    return cv;
}
function WindowLensHero(props) {
    const { rootRef, size, reducedMotion, image = 'https://crazygl.com/samples/hands.avif', useOuterImage = false, outerImage = 'https://crazygl.com/samples/hands-nobg.avif', effect = 'pixelate', cellSize = 9, blurAmount = 7, asciiChars = '@%#*+=-:. ', ditherFg = '#101216', ditherBg = '#f4f1ea', asciiFg = '#10141c', asciiBg = '#f4f1ea', windowType = 'mac-old', windowTitle = 'my window', windowWidth = 46, windowAspect = 0.68, draggable = true, } = props;
    useHeroReady(props);
    const sourceIsVideo = isVideoSrc(image);
    const wantOuter = !!(useOuterImage && outerImage);
    // Hold the hero "not ready" until the still-image source and (optional)
    // outer image — loaded via `new Image()` into WebGL textures the DOM can't
    // observe — settle. The video source is a real DOM <video> (auto-waited),
    // so its gate opens immediately. One gate per asset.
    const [imgReady, setImgReady] = React.useState(false);
    const [outerReady, setOuterReady] = React.useState(false);
    useHeroAssetGate(imgReady);
    useHeroAssetGate(outerReady);
    const canvasRef = React.useRef(null);
    const rootElRef = React.useRef(null);
    const windowElRef = React.useRef(null);
    const contentElRef = React.useRef(null);
    const lensRef = React.useRef(null);
    const glRef = React.useRef({ gl: null, prog: null, u: {}, imgTex: null, outerTex: null, asciiTex: null, imgSize: [16, 9], outerSize: [16, 9], hasOuter: false, asciiN: 10, imgVer: 0, outerVer: 0, asciiVer: 0, lastSig: '', videoFail: false });
    const posRef = React.useRef({ x: 0, y: 0, set: false });
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        // preserveDrawingBuffer keeps the last frame when the render-gate skips a
        // draw (static window) so the canvas doesn't flash empty between frames
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
        if (!gl) {
            console.error('[window-lens] WebGL2 unavailable');
            return;
        }
        const prog = link(gl, VERT, FRAG);
        if (!prog)
            return;
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'a_position');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        const u = {};
        for (const nm of ['u_img', 'u_outer', 'u_ascii', 'u_res', 'u_imgSize', 'u_outerSize', 'u_winMin', 'u_winMax', 'u_winRadius', 'u_mode', 'u_cell', 'u_blur', 'u_asciiCount', 'u_hasOuter', 'u_fg', 'u_bg'])
            u[nm] = gl.getUniformLocation(prog, nm);
        const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
            gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
        const st = glRef.current;
        st.gl = gl;
        st.prog = prog;
        st.u = u;
        st.imgTex = mk();
        st.outerTex = mk();
        st.asciiTex = mk();
        const one = new Uint8Array([128, 128, 128, 255]);
        for (const t of [st.imgTex, st.outerTex, st.asciiTex]) {
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, one);
        }
        st.lastSig = '';
        return () => { st.gl = null; st.prog = null; };
    }, []);
    // load source / outer still images
    const loadInto = React.useCallback((src, which, onSettle) => {
        if (!src) {
            onSettle?.();
            return;
        }
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
            const st = glRef.current, gl = st.gl;
            if (!gl) {
                onSettle?.();
                return;
            }
            const tex = which === 'img' ? st.imgTex : st.outerTex;
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
            const sz = [im.naturalWidth || 16, im.naturalHeight || 9];
            if (which === 'img') {
                st.imgSize = sz;
                st.imgVer++;
            }
            else {
                st.outerSize = sz;
                st.outerVer++;
            }
            onSettle?.();
        };
        im.onerror = () => { onSettle?.(); };
        im.src = src;
    }, []);
    // the main source is a still image only when it isn't a video
    React.useEffect(() => {
        // Video source is a DOM <video> (auto-waited) — open the image gate now.
        if (sourceIsVideo) {
            setImgReady(true);
            return;
        }
        loadInto(String(image || ''), 'img', () => setImgReady(true));
    }, [image, sourceIsVideo, loadInto]);
    React.useEffect(() => { glRef.current.videoFail = false; }, [image]);
    // custom outside image
    React.useEffect(() => {
        glRef.current.hasOuter = wantOuter;
        if (wantOuter)
            loadInto(String(outerImage || ''), 'outer', () => setOuterReady(true));
        else
            setOuterReady(true);
    }, [outerImage, wantOuter, loadInto]);
    // ascii atlas
    React.useEffect(() => {
        const st = glRef.current, gl = st.gl;
        if (!gl)
            return;
        const atlas = buildAsciiAtlas(asciiChars || '@%#*+=-:. ', 64);
        gl.bindTexture(gl.TEXTURE_2D, st.asciiTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
        st.asciiN = (asciiChars || '@%#*+=-:. ').length;
        st.asciiVer++;
    }, [asciiChars]);
    // drag handling
    React.useEffect(() => {
        const titleSel = windowElRef.current?.querySelector('.wl-titlebar');
        if (!titleSel || !draggable)
            return;
        let start = null;
        const down = (e) => {
            const root = rootElRef.current;
            if (!root)
                return;
            start = { mx: e.clientX, my: e.clientY, x: posRef.current.x, y: posRef.current.y };
            e.target.setPointerCapture?.(e.pointerId);
            e.preventDefault();
        };
        const move = (e) => {
            if (!start)
                return;
            const root = rootElRef.current, win = windowElRef.current;
            if (!root || !win)
                return;
            const r = root.getBoundingClientRect();
            const w = win.offsetWidth, h = win.offsetHeight;
            posRef.current.x = clamp(start.x + (e.clientX - start.mx), 0, Math.max(0, r.width - w));
            posRef.current.y = clamp(start.y + (e.clientY - start.my), 0, Math.max(0, r.height - h));
            posRef.current.set = true;
        };
        const up = () => { start = null; };
        titleSel.addEventListener('pointerdown', down);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        return () => { titleSel.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    }, [draggable, windowType]);
    useHeroAnimationFrame(rootRef, () => {
        const st = glRef.current, gl = st.gl, prog = st.prog, canvas = canvasRef.current, root = rootElRef.current, win = windowElRef.current;
        if (!gl || !prog || !canvas || !root || !win)
            return;
        const width = Math.max(1, Math.floor(size.width || canvas.clientWidth || 1));
        const height = Math.max(1, Math.floor(size.height || canvas.clientHeight || 1));
        const dpr = clamp(size.dpr || window.devicePixelRatio || 1, 1, 2);
        const bw = Math.round(width * dpr), bh = Math.round(height * dpr);
        if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw;
            canvas.height = bh;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        }
        // size & place the window
        const winW = clamp(num(windowWidth, 60), 25, 96) / 100 * width;
        const winH = winW * clamp(num(windowAspect, 0.56), 0.3, 1.4);
        win.style.width = `${winW}px`;
        win.style.height = `${winH}px`;
        const baseX = (width - winW) / 2, baseY = (height - winH) / 2;
        if (!posRef.current.set) {
            posRef.current.x = baseX;
            posRef.current.y = baseY;
            posRef.current.set = true;
        }
        // not draggable → always centred (draggable keeps wherever the visitor placed it)
        if (!draggable) {
            posRef.current.x = baseX;
            posRef.current.y = baseY;
        }
        const wx = clamp(posRef.current.x, 0, width - winW), wy = clamp(posRef.current.y, 0, height - winH);
        win.style.left = `${wx}px`;
        win.style.top = `${wy}px`;
        // lock the clear lens to the cover-fit framing of the background
        const lens = lensRef.current, content = contentElRef.current;
        if (lens && content) {
            const rr = root.getBoundingClientRect(), cr = content.getBoundingClientRect();
            lens.style.width = `${width}px`;
            lens.style.height = `${height}px`;
            lens.style.transform = `translate(${rr.left - cr.left}px, ${rr.top - cr.top}px)`;
        }
        // upload the current video frame to the source texture (every frame)
        if (sourceIsVideo && !st.videoFail) {
            const vid = lensRef.current;
            if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
                try {
                    gl.bindTexture(gl.TEXTURE_2D, st.imgTex);
                    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vid);
                    st.imgSize = [vid.videoWidth, vid.videoHeight];
                }
                catch {
                    st.videoFail = true;
                } // CORS-tainted video → leave the outside on the last frame
            }
        }
        const mode = MODES[String(effect)] ?? 0;
        const cellPx = Math.max(2, num(cellSize, 16)) * dpr;
        const blurPx = Math.max(0, num(blurAmount, 14)) * dpr;
        const isAscii = effect === 'ascii';
        const fgHex = isAscii ? asciiFg : ditherFg, bgHex = isAscii ? asciiBg : ditherBg;
        const winMinX = wx * dpr, winMinY = wy * dpr, winMaxX = (wx + winW) * dpr, winMaxY = (wy + winH) * dpr;
        // corner radius of the window chrome, matched to the CSS per style
        const cornerR = (windowType === 'mac-new' ? 12 : windowType === 'win-xp' ? 8 : windowType === 'mac-old' ? 6 : 0) * dpr;
        // change signature — for a static image we only redraw when something moves
        const sig = `${bw}|${bh}|${mode}|${cellPx.toFixed(1)}|${blurPx.toFixed(1)}|${fgHex}|${bgHex}|${st.hasOuter}|${Math.round(winMinX)}|${Math.round(winMinY)}|${Math.round(winMaxX)}|${Math.round(winMaxY)}|${cornerR}|${st.imgVer}|${st.outerVer}|${st.asciiVer}|${st.asciiN}`;
        if (!sourceIsVideo && sig === st.lastSig)
            return; // nothing changed — skip the GL draw
        st.lastSig = sig;
        gl.viewport(0, 0, bw, bh);
        gl.useProgram(prog);
        gl.uniform2f(st.u.u_res, bw, bh);
        gl.uniform2f(st.u.u_imgSize, st.imgSize[0], st.imgSize[1]);
        gl.uniform2f(st.u.u_outerSize, st.outerSize[0], st.outerSize[1]);
        gl.uniform2f(st.u.u_winMin, winMinX, winMinY);
        gl.uniform2f(st.u.u_winMax, winMaxX, winMaxY);
        gl.uniform1f(st.u.u_winRadius, cornerR);
        gl.uniform1i(st.u.u_mode, mode);
        gl.uniform1f(st.u.u_cell, cellPx);
        gl.uniform1f(st.u.u_blur, blurPx);
        gl.uniform1f(st.u.u_asciiCount, Math.max(1, st.asciiN));
        gl.uniform1f(st.u.u_hasOuter, st.hasOuter ? 1 : 0);
        gl.uniform3fv(st.u.u_fg, hexToRgb(fgHex));
        gl.uniform3fv(st.u.u_bg, hexToRgb(bgHex));
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, st.imgTex);
        gl.uniform1i(st.u.u_img, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, st.outerTex);
        gl.uniform1i(st.u.u_outer, 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, st.asciiTex);
        gl.uniform1i(st.u.u_ascii, 2);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    const buttons = windowType === 'mac-old'
        ? _jsxs(_Fragment, { children: [_jsx("span", { className: "wl-btn wl-close" }), _jsx("span", { className: "wl-btn" }), _jsx("span", { className: "wl-btn" })] })
        : windowType === 'mac-new'
            ? _jsxs(_Fragment, { children: [_jsx("span", { className: "wl-dot wl-red" }), _jsx("span", { className: "wl-dot wl-amber" }), _jsx("span", { className: "wl-dot wl-green" })] })
            : _jsxs(_Fragment, { children: [_jsx("span", { className: "wl-sq wl-min", children: _jsx("i", { className: "wl-bar" }) }), _jsx("span", { className: "wl-sq wl-max", children: _jsx("i", { className: "wl-box" }) }), _jsx("span", { className: "wl-sq wl-x", children: _jsx("i", { className: "wl-cross" }) })] });
    return (_jsx(_Fragment, { children: _jsx("crazygl-stage", { children: _jsxs("div", { className: "wl-root", ref: rootElRef, children: [_jsx("canvas", { ref: canvasRef, className: "wl-canvas", "aria-hidden": "true" }), _jsxs("div", { className: `wl-window wl-${windowType}${draggable ? '' : ' wl-static'}`, ref: windowElRef, children: [_jsx("div", { className: "wl-titlebar", children: windowType.startsWith('win') ? _jsxs(_Fragment, { children: [_jsx("span", { className: "wl-title", children: windowTitle }), _jsx("span", { className: "wl-controls", children: buttons })] })
                                    : _jsxs(_Fragment, { children: [_jsx("span", { className: "wl-controls", children: buttons }), _jsx("span", { className: "wl-title", children: windowTitle }), _jsx("span", { className: "wl-controls wl-spacer" })] }) }), _jsx("div", { className: "wl-content", ref: contentElRef, children: sourceIsVideo
                                    ? _jsx("video", { ref: lensRef, className: "wl-lens", src: String(image), muted: true, loop: true, autoPlay: true, playsInline: true, crossOrigin: "anonymous" }, String(image))
                                    : _jsx("img", { ref: lensRef, className: "wl-lens", src: String(image || ''), alt: "", draggable: false }) })] })] }) }) }));
}
export default function WindowLens(props) {
    return _jsx(CrazyGLWrapper, { hero: WindowLensHero, metadata: metadata, ...props });
}
export { metadata };
