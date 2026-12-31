using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;

namespace Charamove
{
    /// <summary>
    /// A figure's frames drawn into one picture (docs/engine-export.md §8): premultiplied, in gamma space, whatever the
    /// project's colour space and render pipeline are, as nothing of the scene takes part in it. The scene then shows the
    /// picture as one thing, so figures lie before or behind one another whole.
    /// </summary>
    internal sealed unsafe class FigurePicture : IDisposable
    {
        const MeshUpdateFlags Quietly = MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontNotifyMeshUsers;
        const int LayerPass = 0;
        const int GlintPass = 1;
        const int MaskPass = 2;
        const int FadePass = 3;

        static readonly int AtlasId = Shader.PropertyToID("_Atlas");
        static readonly int AtlasSizeId = Shader.PropertyToID("_AtlasSize");
        static readonly int MouthId = Shader.PropertyToID("_Mouth");
        static readonly int MouthBlockId = Shader.PropertyToID("_MouthBlock");
        static readonly int StarId = Shader.PropertyToID("_Star");
        static readonly int MaskId = Shader.PropertyToID("_Mask");
        static readonly int CanvasSizeId = Shader.PropertyToID("_CanvasSize");
        static readonly int BottomFadeId = Shader.PropertyToID("_BottomFade");
        static readonly int NeckBandId = Shader.PropertyToID("_NeckBand");
        static readonly int NeckRectId = Shader.PropertyToID("_NeckRect");
        static readonly int NeckColumnsId = Shader.PropertyToID("_NeckColumns");
        static readonly int TintId = Shader.PropertyToID("_Tint");
        static readonly int ClipId = Shader.PropertyToID("_ClipChannel");
        static readonly int CrownId = Shader.PropertyToID("_Crown");
        static readonly int ByFaceId = Shader.PropertyToID("_ByFace");
        static readonly int GlintTopId = Shader.PropertyToID("_GlintTop");
        static readonly int GlintBottomId = Shader.PropertyToID("_GlintBottom");
        static readonly int MaskDrawId = Shader.PropertyToID("_MaskDraw");

        static readonly Vector4[] Channels = { new Vector4(1, 0, 0, 0), new Vector4(0, 1, 0, 0), new Vector4(0, 0, 1, 0), new Vector4(0, 0, 0, 1) };

        internal readonly Vector2 Canvas;
        readonly float bottomFade;
        readonly int atlasWidth;
        readonly int atlasHeight;
        readonly int[] indices;
        readonly Vector3[] points;
        /// <summary>A range of triangles, by its first index and count: its submesh. A figure draws the same few again and again.</summary>
        readonly Dictionary<(uint first, uint count), int> ranges = new Dictionary<(uint, uint), int>();

        readonly Mesh mesh;
        readonly Mesh square;
        readonly Material material;
        readonly Texture2D atlas;
        readonly Texture2D star;
        Texture2D mouth;
        RenderTexture mask;
        RenderTexture picture;
        readonly CommandBuffer commands = new CommandBuffer { name = "Charamove Figure" };
        readonly MaterialPropertyBlock block = new MaterialPropertyBlock();

        /// <summary>The figure as last drawn, premultiplied and in gamma space; null before the first.</summary>
        internal RenderTexture Texture => picture;

        internal FigurePicture(in Native.Layout layout, Shader shader)
        {
            Canvas = new Vector2(layout.canvas_width, layout.canvas_height);
            bottomFade = layout.bottom_fade;
            (atlasWidth, atlasHeight) = ((int)layout.atlas_width, (int)layout.atlas_height);

            var vertices = (int)layout.vertex_count;
            points = new Vector3[vertices];
            var uvs = new float[vertices * 2];
            Marshal.Copy((IntPtr)layout.uvs, uvs, 0, uvs.Length);
            indices = new int[layout.index_count];
            Marshal.Copy((IntPtr)layout.indices, indices, 0, indices.Length);

            mesh = Made(new Mesh { name = "Charamove Figure" });
            mesh.MarkDynamic();
            mesh.SetVertexBufferParams(vertices,
                new VertexAttributeDescriptor(VertexAttribute.Position, VertexAttributeFormat.Float32, 3, 0),
                new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 2, 1));
            mesh.SetVertexBufferData(uvs, 0, 0, uvs.Length, 1, Quietly);
            mesh.SetIndexBufferParams(indices.Length, IndexFormat.UInt32);
            mesh.SetIndexBufferData(indices, 0, 0, indices.Length, Quietly);
            var layers = layout.layers;
            for (var i = 0; i < layout.layer_count; i++) Submesh(layers[i].first_index, layers[i].index_count);

            // A glint's square, its corners told by its places in the star (the shader puts them).
            square = Made(new Mesh { name = "Charamove Glint" });
            square.vertices = new[] { new Vector3(0, 0), new Vector3(1, 0), new Vector3(0, 1), new Vector3(1, 1) };
            square.uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) };
            square.triangles = new[] { 0, 1, 2, 2, 1, 3 };

            // Rows go up as they come, the top first: so a place in the atlas, y down, is where it is read.
            atlas = Read(layout.atlas, atlasWidth, atlasHeight, true);
            star = Read(layout.star, (int)layout.star_size, (int)layout.star_size, false);

            material = Made(new Material(shader));
            material.SetTexture(AtlasId, atlas);
            material.SetTexture(StarId, star);
            material.SetVector(AtlasSizeId, new Vector4(atlasWidth, atlasHeight));
            material.SetVector(CanvasSizeId, Canvas);
            material.SetVector(MouthBlockId, Vector4.zero);
            material.SetFloat(BottomFadeId, bottomFade);
            var neck = layout.neck;
            if (neck.layer >= 0)
            {
                material.SetVector(NeckBandId, new Vector4(neck.fade_start, neck.fade_end, neck.left, neck.right));
                material.SetVector(NeckRectId, new Vector4(neck.atlas[0], neck.atlas[1], neck.atlas[2], neck.atlas[3]));
                var columns = new Vector4[16];
                for (var i = 0; i < 16; i++) columns[i] = new Vector4(neck.columns[2 * i], neck.columns[2 * i + 1]);
                material.SetVectorArray(NeckColumnsId, columns);
            }
        }

        /// <summary>Goes on in another's picture: who shows it goes on doing so.</summary>
        internal void TakeOver(FigurePicture other)
        {
            (picture, mask) = (other.picture, other.mask);
            (other.picture, other.mask) = (null, null);
        }

        public void Dispose()
        {
            commands.Release();
            foreach (var made in new Object[] { mesh, square, material, atlas, star, mouth, mask, picture })
            {
                if (made == null) continue;
                if (made is RenderTexture texture) texture.Release();
                if (Application.isPlaying) Object.Destroy(made); else Object.DestroyImmediate(made);
            }
        }

        /// <summary>
        /// Her painted mouth's block painted anew, into a small texture of its own that is read in place of the atlas inside
        /// the block: the atlas is not uploaded again. To be told of every step's, drawn or not.
        /// </summary>
        internal void Paint(in Native.Patch patch)
        {
            if (patch.pixels == null) return;
            var (width, height) = ((int)patch.width, (int)patch.height);
            if (mouth != null && (mouth.width != width || mouth.height != height))
            {
                if (Application.isPlaying) Object.Destroy(mouth); else Object.DestroyImmediate(mouth);
                mouth = null;
            }
            if (mouth == null) mouth = Empty(width, height, true);
            Fill(mouth, patch.pixels, false);
            material.SetTexture(MouthId, mouth);
            material.SetVector(MouthBlockId, new Vector4((float)patch.x / atlasWidth, (float)patch.y / atlasHeight, (float)width / atlasWidth, (float)height / atlasHeight));
        }

        /// <summary>Draws a frame into the picture, `height` pixels high.</summary>
        internal void Draw(in Native.Frame frame, int height, bool bustFade)
        {
            // Another figure's frame: its points are not as many as are read here.
            if (frame.vertex_count != points.Length) return;
            Fit(height);
            for (var i = 0; i < points.Length; i++) points[i] = new Vector3(frame.positions[2 * i], frame.positions[2 * i + 1]);
            mesh.SetVertexBufferData(points, 0, 0, points.Length, 0, Quietly);
            material.SetTexture(MaskId, mask);

            commands.Clear();
            commands.SetRenderTarget(mask);
            commands.ClearRenderTarget(false, true, Color.clear);
            for (var i = 0; i < frame.mask_count; i++)
            {
                ref var draw = ref frame.masks[i];
                if (draw.index_count == 0 || draw.channel > Native.MaskFaceCoverage) continue;
                block.Clear();
                block.SetVector(ClipId, Channels[draw.channel]);
                block.SetVector(MaskDrawId, new Vector4(draw.weight, draw.channel == Native.MaskFaceSilhouette ? 1 : 0));
                commands.DrawMesh(mesh, Matrix4x4.identity, material, Submesh(draw.first_index, draw.index_count), MaskPass, block);
            }

            commands.SetRenderTarget(picture);
            commands.ClearRenderTarget(false, true, Color.clear);
            for (var i = 0; i < frame.draw_count; i++)
            {
                ref var draw = ref frame.draws[i];
                if (draw.index_count > 0)
                {
                    block.Clear();
                    block.SetVector(TintId, new Vector4(draw.tint[0], draw.tint[1], draw.tint[2], draw.opacity));
                    block.SetVector(ClipId, Channel(draw.clip));
                    block.SetVector(CrownId, new Vector4(draw.crown_start, draw.crown_end, draw.crown_atlas_y, draw.crown_atlas_height));
                    block.SetVector(ByFaceId, new Vector4(draw.by_face, draw.painted, draw.neck_fade));
                    commands.DrawMesh(mesh, Matrix4x4.identity, material, Submesh(draw.first_index, draw.index_count), LayerPass, block);
                }
                // (They come glint by glint, not in the order of the draws; there are a few at most.)
                for (var g = 0; g < frame.glint_count; g++)
                {
                    ref var star = ref frame.glints[g];
                    if (star.after != i) continue;
                    block.Clear();
                    block.SetVector(TintId, new Vector4(star.tint[0], star.tint[1], star.tint[2], star.opacity));
                    // Not clipped, but past her face only where its piece is.
                    block.SetVector(ByFaceId, new Vector4(draw.by_face == Native.FacePast ? Native.FacePast : Native.FaceAnywhere, draw.painted));
                    block.SetVector(GlintTopId, new Vector4(star.corners[0], star.corners[1], star.corners[2], star.corners[3]));
                    block.SetVector(GlintBottomId, new Vector4(star.corners[4], star.corners[5], star.corners[6], star.corners[7]));
                    commands.DrawMesh(square, Matrix4x4.identity, material, 0, GlintPass, block);
                }
            }
            // The whole of her at once, so that layers over layers fade as one.
            if (bustFade && bottomFade > 0) commands.DrawMesh(square, Matrix4x4.identity, material, 0, FadePass);
            // Shown smaller than it is, it is read from these.
            commands.GenerateMips(picture);

            var before = RenderTexture.active;
            Graphics.ExecuteCommandBuffer(commands);
            RenderTexture.active = before;
        }

        /// <summary>The picture's content is gone (a lost graphics device): it is to be drawn again.</summary>
        internal bool Lost => picture == null || !picture.IsCreated();

        static Vector4 Channel(uint clip)
        {
            switch (clip)
            {
                case Native.ClipLeftEye: return Channels[Native.MaskLeftEye];
                case Native.ClipRightEye: return Channels[Native.MaskRightEye];
                case Native.ClipCrown: return Channels[Native.MaskFaceSilhouette];
                case Native.ClipFaceCoverage: return Channels[Native.MaskFaceCoverage];
                default: return Vector4.zero;
            }
        }

        /// <summary>The submesh of a range of triangles, made when there is none yet.</summary>
        int Submesh(uint first, uint count)
        {
            if (ranges.TryGetValue((first, count), out var at)) return at;
            // (A layer not drawn has no triangles, and is asked for by no draw.)
            if (count == 0) return 0;
            int low = int.MaxValue, high = 0;
            for (var i = first; i < first + count; i++)
            {
                low = Math.Min(low, indices[i]);
                high = Math.Max(high, indices[i]);
            }
            at = ranges.Count;
            // (Never fewer than there were: that would cut the triangles off.)
            mesh.subMeshCount = at + 1;
            mesh.SetSubMesh(at, new SubMeshDescriptor((int)first, (int)count) { firstVertex = low, vertexCount = high - low + 1 }, Quietly);
            ranges[(first, count)] = at;
            return at;
        }

        /// <summary>The picture and the mask at this height, made again when it is another.</summary>
        void Fit(int height)
        {
            var most = SystemInfo.maxTextureSize;
            var scale = Mathf.Min(height / Canvas.y, most / Canvas.y, most / Canvas.x);
            var (w, h) = (Mathf.Max(1, Mathf.RoundToInt(Canvas.x * scale)), Mathf.Max(1, Mathf.RoundToInt(Canvas.y * scale)));
            if (picture != null && picture.width == w && picture.height == h)
            {
                if (!picture.IsCreated()) picture.Create();
                if (!mask.IsCreated()) mask.Create();
                return;
            }
            if (picture == null)
            {
                // Linear: what is in it is written and read as it is, so it blends in gamma space in a linear project too.
                picture = Made(new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear) { name = "Charamove Figure", useMipMap = true, autoGenerateMips = false, filterMode = FilterMode.Trilinear });
                mask = Made(new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear) { name = "Charamove Mask", filterMode = FilterMode.Bilinear });
            }
            // The same objects at another size: who shows the picture goes on doing so.
            foreach (var texture in new[] { picture, mask })
            {
                texture.Release();
                texture.width = w;
                texture.height = h;
                texture.wrapMode = TextureWrapMode.Clamp;
                texture.Create();
            }
        }

        static Texture2D Read(byte* pixels, int width, int height, bool mipmaps)
        {
            var texture = Empty(width, height, mipmaps);
            Fill(texture, pixels, true);
            return texture;
        }

        /// <summary>A texture whose bytes are read as they are (no sRGB decode).</summary>
        static Texture2D Empty(int width, int height, bool mipmaps) =>
            Made(new Texture2D(width, height, TextureFormat.RGBA32, mipmaps, true) { wrapMode = TextureWrapMode.Clamp, filterMode = mipmaps ? FilterMode.Trilinear : FilterMode.Bilinear, anisoLevel = 0, ignoreMipmapLimit = true });

        static void Fill(Texture2D texture, byte* pixels, bool last)
        {
            var bytes = new byte[texture.width * texture.height * 4];
            Marshal.Copy((IntPtr)pixels, bytes, 0, bytes.Length);
            texture.SetPixelData(bytes, 0);
            texture.Apply(texture.mipmapCount > 1, last);
        }

        static T Made<T>(T made) where T : Object
        {
            made.hideFlags = HideFlags.HideAndDontSave;
            return made;
        }
    }
}
