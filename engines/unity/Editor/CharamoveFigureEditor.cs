using System;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace Charamove.Editor
{
    /// <summary>The figure's own fields, its place among the sprites, and every number and switch by its name.</summary>
    [CustomEditor(typeof(CharamoveFigure))]
    sealed class CharamoveFigureEditor : UnityEditor.Editor
    {
        static bool showNumbers = true;
        static bool showSwitches = true;
        string find = "";

        public override void OnInspectorGUI()
        {
            DrawDefaultInspector();
            var figure = (CharamoveFigure)target;
            Sorting(figure.GetComponent<MeshRenderer>());
            try
            {
                Parameters(figure);
            }
            catch (Exception error) when (FigureParameters.IsOfTheLibrary(error))
            {
                EditorGUILayout.HelpBox($"The native library charamove_player cannot be used (see the package's README, Building): {error.Message}", MessageType.Error);
            }
        }

        static void Sorting(MeshRenderer renderer)
        {
            var layers = SortingLayer.layers;
            var at = Array.FindIndex(layers, l => l.id == renderer.sortingLayerID);
            EditorGUI.BeginChangeCheck();
            at = EditorGUILayout.Popup("Sorting Layer", at, layers.Select(l => l.name).ToArray());
            var order = EditorGUILayout.IntField("Order in Layer", renderer.sortingOrder);
            if (!EditorGUI.EndChangeCheck()) return;
            Undo.RecordObject(renderer, "Sort Figure");
            if (at >= 0) renderer.sortingLayerID = layers[at].id;
            renderer.sortingOrder = order;
            PrefabUtility.RecordPrefabInstancePropertyModifications(renderer);
        }

        void Parameters(CharamoveFigure figure)
        {
            EditorGUILayout.Space();
            showSwitches = EditorGUILayout.Foldout(showSwitches, "Switches", true);
            if (showSwitches)
                foreach (var s in FigureParameters.Switches)
                {
                    EditorGUI.BeginChangeCheck();
                    var on = EditorGUILayout.Toggle(s.Name, figure.GetSwitch(s.Name));
                    if (EditorGUI.EndChangeCheck()) Change(figure, () => figure.SetSwitch(s.Name, on));
                }
            showNumbers = EditorGUILayout.Foldout(showNumbers, "Parameters", true);
            if (!showNumbers) return;
            find = EditorGUILayout.TextField("Find", find);
            foreach (var n in FigureParameters.Numbers)
            {
                if (n.Name.IndexOf(find, StringComparison.OrdinalIgnoreCase) < 0) continue;
                EditorGUI.BeginChangeCheck();
                var value = EditorGUILayout.Slider(n.Name, figure.GetParameter(n.Name), n.Min, n.Max);
                if (EditorGUI.EndChangeCheck()) Change(figure, () => figure.SetParameter(n.Name, value));
            }
            if (GUILayout.Button("Reset Parameters")) Change(figure, figure.ResetParameters);
        }

        static void Change(CharamoveFigure figure, Action change)
        {
            Undo.RecordObject(figure, "Change Figure");
            change();
            EditorUtility.SetDirty(figure);
            PrefabUtility.RecordPrefabInstancePropertyModifications(figure);
            EditorApplication.QueuePlayerLoopUpdate();
        }
    }
}
