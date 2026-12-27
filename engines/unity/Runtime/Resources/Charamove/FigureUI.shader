// A figure's picture in the UI, on a RawImage whose texture is CharamoveFigure.Texture: masked and clipped as the UI's own
// shader is.
Shader "Charamove/Figure UI"
{
    Properties
    {
        [PerRendererData] _MainTex ("Picture", 2D) = "black" {}
        [HideInInspector] _StencilComp ("Stencil Comparison", Float) = 8
        [HideInInspector] _Stencil ("Stencil ID", Float) = 0
        [HideInInspector] _StencilOp ("Stencil Operation", Float) = 0
        [HideInInspector] _StencilWriteMask ("Stencil Write Mask", Float) = 255
        [HideInInspector] _StencilReadMask ("Stencil Read Mask", Float) = 255
        [HideInInspector] _ColorMask ("Color Mask", Float) = 15
        [Toggle(UNITY_UI_ALPHACLIP)] _UseUIAlphaClip ("Use Alpha Clip", Float) = 0
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" "PreviewType" = "Plane" }
        Stencil
        {
            Ref [_Stencil]
            Comp [_StencilComp]
            Pass [_StencilOp]
            ReadMask [_StencilReadMask]
            WriteMask [_StencilWriteMask]
        }
        Cull Off
        Lighting Off
        ZWrite Off
        ZTest [unity_GUIZTestMode]
        Blend One OneMinusSrcAlpha
        ColorMask [_ColorMask]

        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vertex
            #pragma fragment Fragment
            #pragma multi_compile_local _ UNITY_UI_CLIP_RECT
            #pragma multi_compile_local _ UNITY_UI_ALPHACLIP
            #include "FigurePicture.cginc"
            #include "UnityUI.cginc"

            float4 _ClipRect;

            struct Corner
            {
                float4 at : POSITION;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varying
            {
                float4 position : SV_POSITION;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
                float2 world : TEXCOORD1;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varying Vertex(Corner p)
            {
                Varying o;
                UNITY_SETUP_INSTANCE_ID(p);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.position = UnityObjectToClipPos(p.at);
                o.color = p.color;
                o.uv = p.uv;
                o.world = p.at.xy;
                return o;
            }

            float4 Fragment(Varying i) : SV_Target
            {
                float4 color = FigurePicture(i.uv, float4(1.0, 1.0, 1.0, 1.0));
                // The UI's own colour, as the UI hands it over: in the project's space.
                color.rgb *= i.color.rgb;
                color *= i.color.a;
                #ifdef UNITY_UI_CLIP_RECT
                color *= UnityGet2DClipping(i.world, _ClipRect);
                #endif
                #ifdef UNITY_UI_ALPHACLIP
                clip(color.a - 0.001);
                #endif
                return color;
            }
            ENDHLSL
        }
    }
}
