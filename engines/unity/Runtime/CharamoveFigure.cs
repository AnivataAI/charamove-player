using System;
using System.Collections.Generic;
using UnityEngine;

namespace Charamove
{
    /// <summary>
    /// A figure, drawn live from its package. What is set is where she goes: she eases there, as in the web player. The
    /// parameters are docs/driver.json's, by the same names in every player and plugin.
    /// </summary>
    [ExecuteAlways, DisallowMultipleComponent, RequireComponent(typeof(MeshFilter), typeof(MeshRenderer))]
    [AddComponentMenu("Charamove/Charamove Figure")]
    public sealed class CharamoveFigure : MonoBehaviour
    {
        [Serializable]
        struct NumberSetting
        {
            public string name;
            public float value;
        }

        [Serializable]
        struct SwitchSetting
        {
            public string name;
            public bool on;
        }

        [SerializeField, Tooltip("The figure: a .chara file in the project.")]
        FigureAsset package;
        [SerializeField, Tooltip("She moves on by herself each frame. Off, she moves only by Advance.")]
        bool playing = true;
        [SerializeField, Tooltip("A bust fades out at its lower edge instead of ending in a cut.")]
        bool bustFade;
        [SerializeField, Min(0), Tooltip("Held in a pose, she comes round whole in this many seconds, for a recording that is to loop. 0: she does not.")]
        double loopSeconds;
        [SerializeField, Min(0.01f), Tooltip("Canvas pixels to one unit of the scene.")]
        float pixelsPerUnit = 100;
        [SerializeField, Tooltip("Where on her canvas this object's position is: 0, 0 its lower left corner, 1, 1 its upper right.")]
        Vector2 pivot = new Vector2(0.5f, 0);
        [SerializeField, Range(0.1f, 2), Tooltip("The size of the picture she is drawn into, times her canvas's. Raise it where she is shown large.")]
        float resolution = 1;
        [SerializeField, Tooltip("Her colours are multiplied by this; its alpha fades her whole.")]
        Color color = Color.white;
        // Only what is not at its rest.
        [SerializeField, HideInInspector] List<NumberSetting> numbers = new List<NumberSetting>();
        [SerializeField, HideInInspector] List<SwitchSetting> switches = new List<SwitchSetting>();

        static readonly int PictureId = Shader.PropertyToID("_MainTex");
        static readonly int ColorId = Shader.PropertyToID("_Tint");

        /// <summary>Told apart by this, no two of them blink together.</summary>
        static ulong figures;

        FigureCore core;
        FigurePicture picture;
        /// <summary>The package she is read from, or the last that would not be read: it is not tried each frame.</summary>
        FigureAsset tried;
        byte[] triedManifest;
        Mesh quad;
        Material material;
        (Vector2 canvas, float scale, Vector2 pivot) quadOf;
        /// <summary>Something was changed other than through this class's members: by the inspector, an undo.</summary>
        bool changed;
        double lastTime;
        uint missing;
        uint warned;

        /// <summary>The figure drawn. Another in place of one goes on from where she is, as a change of clothes.</summary>
        public FigureAsset Package
        {
            get => package;
            set
            {
                package = value;
                // (Set while she is off, it is read when she is on again.)
                if (isActiveAndEnabled) Load();
            }
        }

        /// <summary>She moves on by herself each frame. Off, she moves only by <see cref="Advance"/>.</summary>
        public bool Playing { get => playing; set => playing = value; }

        public bool BustFade
        {
            get => bustFade;
            set
            {
                changed |= bustFade != value;
                bustFade = value;
            }
        }

        public Color Color { get => color; set => color = value; }

        public double LoopSeconds
        {
            get => loopSeconds;
            set
            {
                loopSeconds = double.IsNaN(value) || double.IsInfinity(value) ? 0 : Math.Max(0, value);
                core?.SetLoop(loopSeconds);
            }
        }

        /// <summary>Whether a package is read and drawn.</summary>
        public bool IsLoaded => core != null;

        /// <summary>Her canvas's size in pixels; zero with no package.</summary>
        public Vector2 CanvasSize => picture?.Canvas ?? Vector2.zero;

        /// <summary>
        /// The picture she is drawn into, for showing her elsewhere (a RawImage with the shader "Charamove/Figure UI"): its
        /// colours are premultiplied and in gamma space. Null before her first frame.
        /// </summary>
        public Texture Texture => picture?.Texture;

        /// <summary>How far `bodyLift` moves this figure either way; 0 with no package.</summary>
        public float BodyLiftLimit => core?.BodyLiftLimit() ?? 0;

        /// <summary>The names of what the last frame shows and the plugin does not draw (docs/engine-support.json).</summary>
        public IEnumerable<string> Missing
        {
            get
            {
                if (core == null) yield break;
                for (var i = 0; i < FigureParameters.Unsupported.Length; i++)
                    if ((missing >> i & 1) != 0) yield return FigureParameters.Unsupported[i];
            }
        }

        /// <summary>Sets a number by its name, clamped to its range. False for a name there is none of, or no number.</summary>
        public bool SetParameter(string name, float value)
        {
            var at = FigureParameters.NumberIndex(name);
            if (at < 0 || float.IsNaN(value) || float.IsInfinity(value)) return false;
            var number = FigureParameters.Numbers[at];
            value = Mathf.Clamp(value, number.Min, number.Max);
            var had = numbers.FindIndex(n => n.name == name);
            var setting = new NumberSetting { name = name, value = value };
            if (value == number.Rest)
            {
                if (had >= 0) numbers.RemoveAt(had);
            }
            else if (had >= 0) numbers[had] = setting;
            else numbers.Add(setting);
            core?.Set(at, value);
            return true;
        }

        /// <summary>A number as set (where she goes, not where she is by now); 0 for a name there is none of.</summary>
        public float GetParameter(string name)
        {
            foreach (var n in numbers) if (n.name == name) return n.value;
            var at = FigureParameters.NumberIndex(name);
            return at < 0 ? 0 : FigureParameters.Numbers[at].Rest;
        }

        /// <summary>Every number back to its rest; the switches stay.</summary>
        public void ResetParameters()
        {
            numbers.Clear();
            core?.Rest();
        }

        /// <summary>Sets a switch by its name. False for a name there is none of.</summary>
        public bool SetSwitch(string name, bool on)
        {
            var at = FigureParameters.SwitchIndex(name);
            if (at < 0) return false;
            var had = switches.FindIndex(s => s.name == name);
            var setting = new SwitchSetting { name = name, on = on };
            if (on == FigureParameters.Switches[at].Rest)
            {
                if (had >= 0) switches.RemoveAt(had);
            }
            else if (had >= 0) switches[had] = setting;
            else switches.Add(setting);
            core?.SetSwitch(at, on);
            return true;
        }

        public bool GetSwitch(string name)
        {
            foreach (var s in switches) if (s.name == name) return s.on;
            var at = FigureParameters.SwitchIndex(name);
            return at >= 0 && FigureParameters.Switches[at].Rest;
        }

        /// <summary>Where the pointer is on her canvas, -1 to 1 across and down it: she looks there while the switch `followPointer` is on.</summary>
        public void SetPointer(Vector2 at, bool inside = true)
        {
            if (!float.IsNaN(at.x + at.y) && !float.IsInfinity(at.x + at.y)) core?.SetPointer(at.x, at.y, inside);
        }

        /// <summary>A point of the scene on her canvas, -1 to 1 across and down it: what <see cref="SetPointer"/> takes.</summary>
        public Vector2 ToCanvas(Vector3 world)
        {
            var size = CanvasSize / pixelsPerUnit;
            if (size.x <= 0 || size.y <= 0) return Vector2.zero;
            var local = transform.InverseTransformPoint(world);
            return new Vector2((local.x / size.x + pivot.x) * 2 - 1, 1 - (local.y / size.y + pivot.y) * 2);
        }

        /// <summary>She blinks now.</summary>
        public void Blink() => core?.Blink();

        /// <summary>Moves her on by `seconds` and draws her there.</summary>
        public void Advance(double seconds)
        {
            if (changed || Stale) Apply();
            if (core == null || !(seconds >= 0) || double.IsInfinity(seconds)) return;
            try
            {
                var frame = core.Step(seconds);
                picture.Paint(frame.patch);
                picture.Draw(frame, Mathf.CeilToInt(picture.Canvas.y * resolution), bustFade);
                missing = frame.missing;
            }
            catch (FigureException error)
            {
                Fail(error.Message);
                return;
            }
            if ((missing & ~warned) != 0)
            {
                warned |= missing;
                Debug.LogWarning($"{name}: this figure shows {string.Join(", ", Missing)}, which the plugin does not draw yet (docs/engine-support.json).", this);
            }
            Show();
        }

        void Reset()
        {
            var renderer = GetComponent<MeshRenderer>();
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
        }

        void OnValidate() => changed = true;

        void OnEnable()
        {
#if UNITY_EDITOR
            UnityEditor.AssemblyReloadEvents.beforeAssemblyReload += Release;
#endif
            lastTime = Time.realtimeSinceStartupAsDouble;
            if (core == null) Load();
        }

        // Kept while a game turns her off, so she is drawn at once when it turns her on again.
        void OnDisable()
        {
#if UNITY_EDITOR
            UnityEditor.AssemblyReloadEvents.beforeAssemblyReload -= Release;
            if (!Application.isPlaying) Release();
#endif
        }

        void OnDestroy() => Release();

        // After the game's own scripts have said where she goes.
        void LateUpdate()
        {
            if (changed || Stale) Apply();
            if (core == null) return;
            var now = Time.realtimeSinceStartupAsDouble;
            // (Outside play mode the editor's own delta is of no use.)
            var delta = Application.isPlaying ? Time.deltaTime : now - lastTime;
            lastTime = now;
            if (playing)
            {
                // A paused game (a time scale of 0) holds her where she is.
                if (delta > 0 || picture.Lost) Advance(delta); else Show();
#if UNITY_EDITOR
                if (!Application.isPlaying) UnityEditor.EditorApplication.QueuePlayerLoopUpdate();
#endif
            }
            else if (picture.Lost) Advance(0);
            else Show();
        }

        /// <summary>Her package is another than the one tried last, or was imported again.</summary>
        bool Stale => package != tried || (package != null && !ReferenceEquals(package.Manifest, triedManifest));

        /// <summary>Takes up what was changed from outside.</summary>
        void Apply()
        {
            changed = false;
            if (Stale || (package != null && core == null))
            {
                Load();
                return;
            }
            Settle();
            // Held, she is drawn again for what is not hers to move by: her picture's size, her fade.
            if (!playing) Advance(0);
        }

        void Load()
        {
            changed = false;
            tried = package;
            triedManifest = package == null ? null : package.Manifest;
            if (package == null)
            {
                Release();
                return;
            }
            FigurePicture next;
            try
            {
                if (core == null) core = new FigureCore(package.Manifest, package.Atlas, ++figures);
                else core.Replace(package.Manifest, package.Atlas);
                next = new FigurePicture(core.Layout(), Shaders.Layers);
            }
            catch (FigureException error)
            {
                // A package refused in place of another: she stays as she was.
                if (error.BadPackage && picture != null)
                {
                    Debug.LogError($"{name}: {package.name} is not a figure this player reads: {error.Message}", this);
                    return;
                }
                Fail($"{package.name}: {error.Message}");
                return;
            }
            catch (Exception error) when (FigureParameters.IsOfTheLibrary(error))
            {
                Fail($"the native library charamove_player cannot be used (see the package's README, Building): {error.Message}");
                return;
            }
            catch (Exception error)
            {
                // Her core may be the new figure already, which the picture held is not of: neither is kept.
                Fail($"{package.name} cannot be drawn: {error.Message}");
                return;
            }
            if (picture != null) next.TakeOver(picture);
            picture?.Dispose();
            picture = next;
            warned = 0;
            Settle();
            Advance(0);
        }

        void Settle()
        {
            if (core == null) return;
            core.Rest();
            foreach (var n in numbers)
            {
                var at = FigureParameters.NumberIndex(n.name);
                if (at >= 0) core.Set(at, n.value);
            }
            for (var i = 0; i < FigureParameters.Switches.Count; i++) core.SetSwitch(i, GetSwitch(FigureParameters.Switches[i].Name));
            core.SetLoop(loopSeconds);
        }

        void Fail(string why)
        {
            Debug.LogError($"{name}: {why}", this);
            var failed = (tried, triedManifest);
            Release();
            (tried, triedManifest) = failed;
        }

        void Release()
        {
            tried = null;
            triedManifest = null;
            missing = 0;
            core?.Dispose();
            core = null;
            picture?.Dispose();
            picture = null;
            foreach (var made in new UnityEngine.Object[] { quad, material })
            {
                if (made == null) continue;
                if (Application.isPlaying) Destroy(made); else DestroyImmediate(made);
            }
            quad = null;
            material = null;
            quadOf = default;
            if (this == null) return;
            if (TryGetComponent<MeshFilter>(out var filter)) filter.sharedMesh = null;
            if (TryGetComponent<MeshRenderer>(out var renderer)) renderer.sharedMaterial = null;
        }

        /// <summary>Her picture in the scene: a quad as large as her canvas.</summary>
        void Show()
        {
            if (material == null)
            {
                material = new Material(Shaders.Scene) { hideFlags = HideFlags.HideAndDontSave };
                GetComponent<MeshRenderer>().sharedMaterial = material;
            }
            material.SetTexture(PictureId, picture.Texture);
            // (Set as a vector: as a colour, a linear project would convert it, and it is for a picture in gamma space.)
            material.SetVector(ColorId, color);

            var size = (picture.Canvas, pixelsPerUnit, pivot);
            if (quad != null && quadOf == size) return;
            quadOf = size;
            if (quad == null)
            {
                quad = new Mesh { name = "Charamove Picture", hideFlags = HideFlags.HideAndDontSave };
                quad.vertices = new Vector3[4];
                quad.uv = new[] { new Vector2(0, 0), new Vector2(0, 1), new Vector2(1, 1), new Vector2(1, 0) };
                quad.triangles = new[] { 0, 1, 2, 0, 2, 3 };
                GetComponent<MeshFilter>().sharedMesh = quad;
            }
            var extent = picture.Canvas / Mathf.Max(pixelsPerUnit, 0.01f);
            var low = -Vector2.Scale(extent, pivot);
            quad.vertices = new[] { new Vector3(low.x, low.y), new Vector3(low.x, low.y + extent.y), new Vector3(low.x + extent.x, low.y + extent.y), new Vector3(low.x + extent.x, low.y) };
            quad.RecalculateBounds();
        }

        static class Shaders
        {
            // In a Resources folder, so that a built game has them.
            internal static Shader Layers => Of("FigureLayers");
            internal static Shader Scene => Of("Figure");

            static Shader Of(string file) => Resources.Load<Shader>("Charamove/" + file) ?? throw new FigureException(false, $"the shader {file} is not in the package");
        }
    }
}
