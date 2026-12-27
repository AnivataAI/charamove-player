// A figure's picture in the scene, as a sprite is: unlit, sorted with the transparent. For the built-in render pipeline and
// URP, which draws a pass that names no light mode.
Shader "Charamove/Figure"
{
    Properties
    {
        [NoScaleOffset] _MainTex ("Picture", 2D) = "black" {}
        // A plain vector: a colour would be converted in a linear project, and this one is for gamma space.
        _Tint ("Tint", Vector) = (1, 1, 1, 1)
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" "PreviewType" = "Plane" }
        Cull Off
        ZWrite Off
        Blend One OneMinusSrcAlpha

        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vertex
            #pragma fragment Fragment
            #pragma multi_compile_instancing
            #include "FigurePicture.cginc"

            float4 _Tint;

            struct Corner
            {
                float4 at : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varying
            {
                float4 position : SV_POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varying Vertex(Corner p)
            {
                Varying o;
                UNITY_SETUP_INSTANCE_ID(p);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.position = UnityObjectToClipPos(p.at);
                o.uv = p.uv;
                return o;
            }

            float4 Fragment(Varying i) : SV_Target
            {
                return FigurePicture(i.uv, _Tint);
            }
            ENDHLSL
        }
    }
}
