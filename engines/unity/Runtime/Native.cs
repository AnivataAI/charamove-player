using System;
using System.Runtime.InteropServices;

namespace Charamove
{
    /// <summary>
    /// engines/native/include/charamove_player.h, one for one: the same names without their prefix, the same order, the
    /// same types. What each means is written there. (engines/native/tests/unity.rs holds this file to the header.)
    /// </summary>
    internal static unsafe class Native
    {
        const string Library = "charamove_player";
        const CallingConvention C = CallingConvention.Cdecl;

        internal const uint AbiVersion = 1;

        internal const int Ok = 0;
        internal const int InvalidArgument = 1;
        internal const int BadPackage = 2;
        internal const int Broken = 3;

        internal const int SideNone = 0;
        internal const int SideLeft = 1;
        internal const int SideRight = 2;

        internal const uint MaskLeftEye = 0;
        internal const uint MaskRightEye = 1;
        internal const uint MaskFaceSilhouette = 2;
        internal const uint MaskFaceCoverage = 3;

        internal const uint DrawOwn = 0;
        internal const uint DrawBehind = 1;
        internal const uint DrawCrown = 2;
        internal const uint DrawBrowOverHair = 3;

        internal const uint ClipNone = 0;
        internal const uint ClipLeftEye = 1;
        internal const uint ClipRightEye = 2;
        internal const uint ClipCrown = 3;
        internal const uint ClipFaceCoverage = 4;

        internal const uint FaceAnywhere = 0;
        internal const uint FaceOn = 1;
        internal const uint FacePast = 2;

        [StructLayout(LayoutKind.Sequential)]
        internal struct Number
        {
            public byte* name;
            public float rest;
            public float min;
            public float max;
            public uint unsupported;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Switch
        {
            public byte* name;
            public uint rest;
            public uint reserved;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Layer
        {
            public byte* name;
            public byte* role;
            public int side;
            public uint first_vertex;
            public uint vertex_count;
            public uint first_index;
            public uint index_count;
            public fixed float atlas[4];
            public uint reserved;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct NeckFade
        {
            public int layer;
            public float fade_start;
            public float fade_end;
            public float left;
            public float right;
            public fixed float atlas[4];
            public fixed float columns[32];
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct CryingEye
        {
            public int layer;
            public fixed float atlas[4];
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Layout
        {
            public byte* atlas;
            public float* uvs;
            public uint* indices;
            public Layer* layers;
            public byte* star;
            public uint atlas_width;
            public uint atlas_height;
            public uint vertex_count;
            public uint index_count;
            public uint layer_count;
            public uint star_size;
            public float canvas_width;
            public float canvas_height;
            public float bottom_fade;
            public NeckFade neck;
            public CryingEye crying_left;
            public CryingEye crying_right;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct MaskDraw
        {
            public uint layer;
            public uint channel;
            public uint first_index;
            public uint index_count;
            public float weight;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Draw
        {
            public uint layer;
            public uint kind;
            public uint first_index;
            public uint index_count;
            public float opacity;
            public fixed float tint[3];
            public uint clip;
            public float crown_start;
            public float crown_end;
            public float crown_atlas_y;
            public float crown_atlas_height;
            public uint by_face;
            public float painted;
            public uint neck_fade;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Glint
        {
            public uint layer;
            public uint after;
            public fixed float corners[8];
            public fixed float tint[3];
            public float opacity;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Patch
        {
            public byte* pixels;
            public uint x;
            public uint y;
            public uint width;
            public uint height;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct Frame
        {
            public float* positions;
            public MaskDraw* masks;
            public Draw* draws;
            public Glint* glints;
            public Patch patch;
            public uint vertex_count;
            public uint mask_count;
            public uint draw_count;
            public uint glint_count;
            public uint missing;
            public float cry_time;
            public float cry;
            public uint reserved;
            public double time;
        }

        [DllImport(Library, CallingConvention = C)] internal static extern uint charamove_abi_version();
        [DllImport(Library, CallingConvention = C)] internal static extern byte* charamove_version();
        [DllImport(Library, CallingConvention = C)] internal static extern byte* charamove_last_error();
        [DllImport(Library, CallingConvention = C)] internal static extern uint charamove_numbers(Number** numbers);
        [DllImport(Library, CallingConvention = C)] internal static extern uint charamove_switches(Switch** switches);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_number_index(byte* name);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_switch_index(byte* name);
        [DllImport(Library, CallingConvention = C)] internal static extern uint charamove_unsupported(byte*** names);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_read(byte* manifest, UIntPtr manifest_size, byte* atlas_png, UIntPtr atlas_png_size, ulong seed, IntPtr* figure);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_replace(IntPtr figure, byte* manifest, UIntPtr manifest_size, byte* atlas_png, UIntPtr atlas_png_size);
        [DllImport(Library, CallingConvention = C)] internal static extern void charamove_free(IntPtr figure);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_set(IntPtr figure, uint number, float value);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_get(IntPtr figure, uint number, float* value);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_get_current(IntPtr figure, uint number, float* value);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_rest(IntPtr figure);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_set_switch(IntPtr figure, uint which, uint on);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_get_switch(IntPtr figure, uint which, uint* on);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_set_pointer(IntPtr figure, double x, double y, uint inside);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_blink(IntPtr figure);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_set_blink(IntPtr figure, float left, float right);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_set_loop(IntPtr figure, double seconds);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_body_lift_limit(IntPtr figure, float* limit);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_layout(IntPtr figure, Layout* layout);
        [DllImport(Library, CallingConvention = C)] internal static extern int charamove_step(IntPtr figure, double seconds, Frame* frame);

        internal static string Text(byte* text) => Marshal.PtrToStringUTF8((IntPtr)text) ?? "";
    }
}
