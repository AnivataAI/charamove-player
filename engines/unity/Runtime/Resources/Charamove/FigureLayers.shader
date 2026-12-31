// A figure's frame drawn into its picture: rust/src/render/rig.wgsl's fragment stage, for what the C interface hands over
// (docs/engine-export.md, section 8), as engines/godot/src/shaders.rs has it for Godot. Nothing of the scene, its
// cameras or its render pipeline takes part: the positions are her canvas's pixels, y down, and all colours are
// premultiplied and in gamma space, read and written as they are.
Shader "Hidden/Charamove/FigureLayers"
{
    SubShader
    {
        Cull Off
        ZWrite Off
        ZTest Always

        HLSLINCLUDE
        #pragma target 3.0
        #include "UnityCG.cginc"

        sampler2D _Atlas;
        float4 _AtlasSize;
        // Her painted mouth's block of the atlas, painted anew: read from its own texture; no block before the first.
        sampler2D _Mouth;
        float4 _MouthBlock;
        float4 _CanvasSize;

        struct Corner
        {
            float3 at : POSITION;
            float2 uv : TEXCOORD0;
        };

        struct Varying
        {
            float4 position : SV_POSITION;
            float2 uv : TEXCOORD0;
            // Her canvas across and down, 0 to 1.
            float2 canvas : TEXCOORD1;
        };

        // A place on her canvas in the picture, whose first row, v = 0, is the canvas's bottom, as Unity's textures are.
        float4 InPicture(float2 canvas)
        {
            float2 at = canvas * 2.0 - 1.0;
            #if !UNITY_UV_STARTS_AT_TOP
            at.y = -at.y;
            #endif
            return float4(at, 0.5, 1.0);
        }

        // The atlas's regions are 8 pixels apart: read no coarser than level 1.5, so a region drawn small does not take in
        // its neighbours.
        float4 AtlasAt(float2 uv)
        {
            float2 dx = ddx(uv * _AtlasSize.xy);
            float2 dy = ddy(uv * _AtlasSize.xy);
            float level = clamp(0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-8)), 0.0, 1.5);
            float4 color = tex2Dlod(_Atlas, float4(uv, 0.0, level));
            if (_MouthBlock.z > 0.0)
            {
                float2 local = (uv - _MouthBlock.xy) / _MouthBlock.zw;
                if (all(local >= 0.0) && all(local < 1.0))
                    color = tex2Dlod(_Mouth, float4(local, 0.0, level));
            }
            return color;
        }

        Varying Drawn(Corner p)
        {
            Varying o;
            o.canvas = p.at.xy / _CanvasSize.xy;
            o.position = InPicture(o.canvas);
            o.uv = p.uv;
            return o;
        }

        // What a draw is multiplied by for what clips it.
        sampler2D _Mask;
        // The mask's channel it is clipped by, 1 there; all 0: by none.
        float4 _ClipChannel;
        // Her scalp's band down the atlas: start, end, the atlas's y and height it is measured in. No band: end <= start.
        float4 _Crown;
        // x: 1 only where her face covers at least y, 2 only where it covers less. z: 1 when it fades as her neck does.
        float4 _ByFace;
        // Her neck fading into her open top: start, end, left, right; its place in the atlas; 16 columns' start and end.
        float4 _NeckBand;
        float4 _NeckRect;
        float4 _NeckColumns[16];
        // rgb, and opacity.
        float4 _Tint;

        float NeckOpacity(float2 uv)
        {
            float2 local = (uv - _NeckRect.xy) / _NeckRect.zw;
            float2 band = _NeckBand.xy;
            if (_NeckBand.w > _NeckBand.z)
            {
                float column = clamp((local.x - _NeckBand.z) / (_NeckBand.w - _NeckBand.z), 0.0, 1.0) * 15.0;
                int left = min((int)floor(column), 14);
                band = lerp(_NeckColumns[left].xy, _NeckColumns[left + 1].xy, column - left);
            }
            return 1.0 - smoothstep(band.x, band.y, local.y);
        }

        float4 MaskAt(float2 canvas)
        {
            return tex2Dlod(_Mask, float4(canvas.x, 1.0 - canvas.y, 0.0, 0.0));
        }

        float ByFace(float coverage)
        {
            if (_ByFace.x > 1.5) return coverage < _ByFace.y ? 1.0 : 0.0;
            if (_ByFace.x > 0.5) return coverage >= _ByFace.y ? 1.0 : 0.0;
            return 1.0;
        }
        ENDHLSL

        // 0: a layer's triangles over all before them.
        Pass
        {
            Blend One OneMinusSrcAlpha

            HLSLPROGRAM
            #pragma editor_sync_compilation
            #pragma vertex Drawn
            #pragma fragment Layer

            float4 Layer(Varying i) : SV_Target
            {
                float4 color = AtlasAt(i.uv);
                color.rgb *= _Tint.rgb;
                float4 mask = MaskAt(i.canvas);
                float k = _Tint.a * ByFace(mask.a);
                if (dot(_ClipChannel, 1.0) > 0.5) k *= dot(mask, _ClipChannel);
                if (_Crown.y > _Crown.x) k *= 1.0 - smoothstep(_Crown.x, _Crown.y, (i.uv.y - _Crown.z) / _Crown.w);
                if (_ByFace.z > 0.5) k *= NeckOpacity(i.uv);
                return color * k;
            }
            ENDHLSL
        }

        // 1: a glint's star on its square.
        Pass
        {
            Blend One OneMinusSrcAlpha

            HLSLPROGRAM
            #pragma editor_sync_compilation
            #pragma vertex Cornered
            #pragma fragment Glint

            sampler2D _Star;
            // Its corners: top left and top right, bottom left and bottom right.
            float4 _GlintTop;
            float4 _GlintBottom;

            Varying Cornered(Corner p)
            {
                float4 edge = p.uv.y > 0.5 ? _GlintBottom : _GlintTop;
                Varying o;
                o.canvas = (p.uv.x > 0.5 ? edge.zw : edge.xy) / _CanvasSize.xy;
                o.position = InPicture(o.canvas);
                o.uv = p.uv;
                return o;
            }

            float4 Glint(Varying i) : SV_Target
            {
                float4 color = tex2Dlod(_Star, float4(i.uv, 0.0, 0.0));
                color.rgb *= _Tint.rgb;
                return color * (_Tint.a * ByFace(MaskAt(i.canvas).a));
            }
            ENDHLSL
        }

        // 2: a draw into one of the mask's channels, src + dst * (1 - src) in each: the others get nothing and keep theirs.
        Pass
        {
            Blend One OneMinusSrcColor, One OneMinusSrcAlpha

            HLSLPROGRAM
            #pragma editor_sync_compilation
            #pragma vertex Drawn
            #pragma fragment Masked

            // Its weight, and 1 for her face's silhouette, cut at a quarter.
            float4 _MaskDraw;

            float4 Masked(Varying i) : SV_Target
            {
                float a = AtlasAt(i.uv).a * _MaskDraw.x;
                if (_MaskDraw.y > 0.5) a = step(0.25, a);
                return a * _ClipChannel;
            }
            ENDHLSL
        }

        // 3: a bust's lower edge faded out, over all that is drawn.
        Pass
        {
            Blend Zero SrcAlpha

            HLSLPROGRAM
            #pragma editor_sync_compilation
            #pragma vertex Whole
            #pragma fragment Fade

            // The share of her canvas's height it takes.
            float _BottomFade;

            Varying Whole(Corner p)
            {
                Varying o;
                o.canvas = p.uv;
                o.position = InPicture(o.canvas);
                o.uv = p.uv;
                return o;
            }

            float4 Fade(Varying i) : SV_Target
            {
                return smoothstep(0.0, 1.0, (1.0 - i.canvas.y) / _BottomFade);
            }
            ENDHLSL
        }
    }
}
