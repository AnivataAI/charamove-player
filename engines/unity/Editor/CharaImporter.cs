using System;
using System.IO;
using UnityEditor;
using UnityEditor.AssetImporters;
using UnityEngine;

namespace Charamove.Editor
{
    /// <summary>
    /// A `.chara` file as an asset: a prefab with the figure ready to be dragged into a scene, and her package in it for a
    /// <see cref="CharamoveFigure"/> made by hand.
    /// </summary>
    [ScriptedImporter(1, FigureFile.Ending)]
    sealed class CharaImporter : ScriptedImporter
    {
        [SerializeField, Min(0.01f), Tooltip("Canvas pixels to one unit of the scene.")]
        float pixelsPerUnit = 100;

        public override void OnImportAsset(AssetImportContext context)
        {
            byte[] manifest, atlas;
            try
            {
                (manifest, atlas) = FigureFile.Read(context.assetPath);
            }
            catch (Exception error) when (error is IOException || error is InvalidDataException || error is UnauthorizedAccessException)
            {
                context.LogImportError(error.Message);
                return;
            }
            var name = Path.GetFileNameWithoutExtension(context.assetPath);
            var package = FigureAsset.Of(manifest, atlas);
            package.name = name;
            context.AddObjectToAsset("package", package);

            var figure = new GameObject(name, typeof(CharamoveFigure));
            var fields = new SerializedObject(figure.GetComponent<CharamoveFigure>());
            fields.FindProperty("package").objectReferenceValue = package;
            fields.FindProperty("pixelsPerUnit").floatValue = pixelsPerUnit;
            fields.ApplyModifiedPropertiesWithoutUndo();
            var renderer = figure.GetComponent<MeshRenderer>();
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            context.AddObjectToAsset("figure", figure);
            context.SetMainObject(figure);
        }
    }

    /// <summary>A folder with a package's two files, or an export bundle's, made into the `.chara` file the project imports.</summary>
    static class CharaFolder
    {
        const string Item = "Assets/Charamove/Make a .chara of This Folder";

        [MenuItem(Item, true)]
        static bool CanMake() => Folder() != null;

        [MenuItem(Item)]
        static void Make()
        {
            var folder = Folder();
            var path = AssetDatabase.GenerateUniqueAssetPath(folder.TrimEnd('/') + "." + FigureFile.Ending);
            var (manifest, atlas) = FigureFile.Read(folder);
            FigureFile.Write(path, manifest, atlas);
            AssetDatabase.ImportAsset(path);
            Selection.activeObject = AssetDatabase.LoadMainAssetAtPath(path);
        }

        static string Folder()
        {
            var path = AssetDatabase.GetAssetPath(Selection.activeObject);
            return AssetDatabase.IsValidFolder(path) && FigureFile.PackageFolder(path) != null ? path : null;
        }
    }
}
