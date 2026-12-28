// What the drawing on the graphics card has in common.

import { FigureError } from '../package/errors'

export interface Program { program: WebGLProgram, at: Record<string, WebGLUniformLocation | null> }

/** Throws a FigureError when the card refuses it. */
export function makeProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const why = [...gl.getAttachedShaders(program) ?? []].map(s => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new FigureError('anime25dPlaybackFailed', { reason: why ?? '' })
  }
  const at: Program['at'] = {}
  const count = gl.isContextLost() ? 0 : gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i)!
    at[name] = gl.getUniformLocation(program, name)
  }
  return { program, at }
}

export function sampling(gl: WebGL2RenderingContext, filter: number): void {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}

/** Has the program in use read a picture through `at`. */
export function bindPicture(gl: WebGL2RenderingContext, unit: number, texture: WebGLTexture, at: WebGLUniformLocation): void {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.uniform1i(at, unit)
}
