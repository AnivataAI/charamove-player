// Reading a figure's picture for the scene.
#ifndef CHARAMOVE_FIGURE_PICTURE
#define CHARAMOVE_FIGURE_PICTURE

#include "UnityCG.cginc"

sampler2D _MainTex;

// Its colour as the project blends it: premultiplied, and linear in a linear project.
float4 FigurePicture(float2 uv, float4 tint)
{
    float4 color = tex2D(_MainTex, uv);
    color.rgb *= tint.rgb;
    #ifndef UNITY_COLORSPACE_GAMMA
    if (color.a > 0.0)
    {
        float3 straight = saturate(color.rgb / color.a);
        color.rgb = float3(GammaToLinearSpaceExact(straight.r), GammaToLinearSpaceExact(straight.g), GammaToLinearSpaceExact(straight.b)) * color.a;
    }
    #endif
    return color * tint.a;
}

#endif
