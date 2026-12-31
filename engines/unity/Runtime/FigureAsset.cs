using UnityEngine;

namespace Charamove
{
    /// <summary>A figure package as an asset: what a `.chara` file in the project is imported as.</summary>
    [PreferBinarySerialization]
    public sealed class FigureAsset : ScriptableObject
    {
        [SerializeField, HideInInspector] byte[] manifest;
        [SerializeField, HideInInspector] byte[] atlas;

        internal byte[] Manifest => manifest;
        internal byte[] Atlas => atlas;

        /// <summary>A package from its two files' bytes, as a game that downloads its figures has them.</summary>
        public static FigureAsset Of(byte[] manifest, byte[] atlasPng)
        {
            var asset = CreateInstance<FigureAsset>();
            asset.manifest = manifest;
            asset.atlas = atlasPng;
            return asset;
        }

        /// <summary>A package from a `.chara` file or a folder on disk, while the game runs.</summary>
        public static FigureAsset FromFile(string path)
        {
            var (manifest, atlas) = FigureFile.Read(path);
            return Of(manifest, atlas);
        }
    }
}
