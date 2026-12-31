using System;
using System.IO;
using System.IO.Compression;

namespace Charamove
{
    /// <summary>
    /// A figure package's two files, from a `.chara` (a zip with manifest.json and atlas.png at its root) or from a folder
    /// that holds them, itself or in its `figure/` (an export bundle).
    /// </summary>
    public static class FigureFile
    {
        public const string Ending = "chara";
        const string Manifest = "manifest.json";
        const string Atlas = "atlas.png";

        /// <summary>The most either may be, unpacked: a file comes from anyone.</summary>
        const int MostManifest = 64 * 1024 * 1024;
        const int MostAtlas = 256 * 1024 * 1024;

        /// <summary>The folder at `path` that holds a package, or null.</summary>
        public static string PackageFolder(string path)
        {
            foreach (var folder in new[] { Path.Combine(path, "figure"), path })
                if (File.Exists(Path.Combine(folder, Manifest)) && File.Exists(Path.Combine(folder, Atlas)))
                    return folder;
            return null;
        }

        /// <summary>Reads a `.chara` file or a folder. Throws an <see cref="IOException"/> or <see cref="InvalidDataException"/> that says why not.</summary>
        public static (byte[] manifest, byte[] atlas) Read(string path)
        {
            if (Directory.Exists(path))
            {
                var folder = PackageFolder(path) ?? throw new InvalidDataException($"{path} holds no {Manifest} and {Atlas}.");
                return (File.ReadAllBytes(Path.Combine(folder, Manifest)), File.ReadAllBytes(Path.Combine(folder, Atlas)));
            }
            using var file = File.OpenRead(path);
            // Other programs end files of their own the same.
            var start = new byte[4];
            if (Fill(file, start) < 4 || start[0] != 'P' || start[1] != 'K' || start[2] != 3 || start[3] != 4)
                throw new InvalidDataException($"{path} is not a figure in one file.");
            file.Position = 0;
            using var zip = new ZipArchive(file, ZipArchiveMode.Read);
            return (Entry(zip, path, Manifest, MostManifest), Entry(zip, path, Atlas, MostAtlas));
        }

        /// <summary>Writes the two into a new `.chara` file at `path`.</summary>
        public static void Write(string path, byte[] manifest, byte[] atlas)
        {
            using var file = new FileStream(path, FileMode.CreateNew);
            using var zip = new ZipArchive(file, ZipArchiveMode.Create);
            foreach (var (name, bytes, level) in new[] { (Manifest, manifest, CompressionLevel.Optimal), (Atlas, atlas, CompressionLevel.NoCompression) })
            {
                using var entry = zip.CreateEntry(name, level).Open();
                entry.Write(bytes, 0, bytes.Length);
            }
        }

        static byte[] Entry(ZipArchive zip, string path, string name, int most)
        {
            var entry = zip.GetEntry(name) ?? throw new InvalidDataException($"{path} holds no {name}: it is not a figure in one file.");
            using var from = entry.Open();
            using var to = new MemoryStream();
            var some = new byte[81920];
            int read;
            // By what comes out, whatever the file says it is.
            while ((read = from.Read(some, 0, some.Length)) > 0)
            {
                if (to.Length + read > most) throw new InvalidDataException($"{path}: its {name} is too large.");
                to.Write(some, 0, read);
            }
            return to.ToArray();
        }

        static int Fill(Stream from, byte[] into)
        {
            var have = 0;
            int read;
            while (have < into.Length && (read = from.Read(into, have, into.Length - have)) > 0) have += read;
            return have;
        }
    }
}
