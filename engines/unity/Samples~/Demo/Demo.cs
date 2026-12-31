using UnityEngine;

namespace Charamove.Samples
{
    /// <summary>
    /// She looks at the pointer and smiles while the mouse button is held. Put it on an object with a figure, seen by the main
    /// camera. (It reads the mouse with UnityEngine.Input.)
    /// </summary>
    [RequireComponent(typeof(CharamoveFigure))]
    public sealed class Demo : MonoBehaviour
    {
        CharamoveFigure figure;

        void Start()
        {
            figure = GetComponent<CharamoveFigure>();
            figure.SetSwitch("followPointer", true);
        }

        void Update()
        {
            var view = Camera.main;
            if (view == null) return;
            var mouse = Input.mousePosition;
            mouse.z = Vector3.Dot(transform.position - view.transform.position, view.transform.forward);
            var at = figure.ToCanvas(view.ScreenToWorldPoint(mouse));
            figure.SetPointer(new Vector2(Mathf.Clamp(at.x, -1, 1), Mathf.Clamp(at.y, -1, 1)));
            var smile = Input.GetMouseButton(0) ? 1f : 0f;
            figure.SetParameter("eyeSmile", smile * 0.7f);
            figure.SetParameter("lipCurve", smile * 0.6f);
        }
    }
}
