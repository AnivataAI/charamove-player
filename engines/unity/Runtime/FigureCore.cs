using System;

namespace Charamove
{
    /// <summary>A figure of the native library: read, moved and asked for its frames. Not shared between threads.</summary>
    internal sealed unsafe class FigureCore : IDisposable
    {
        IntPtr figure;

        internal FigureCore(byte[] manifest, byte[] atlas, ulong seed)
        {
            // Read first: it is what sees to the library's version.
            _ = FigureParameters.Numbers;
            IntPtr read;
            fixed (byte* m = manifest, a = atlas)
                Check(Native.charamove_read(m, Size(manifest), a, Size(atlas), seed, &read));
            figure = read;
        }

        ~FigureCore() => Free();

        public void Dispose()
        {
            Free();
            GC.SuppressFinalize(this);
        }

        void Free()
        {
            if (figure == IntPtr.Zero) return;
            Native.charamove_free(figure);
            figure = IntPtr.Zero;
        }

        /// <summary>Another package in place of hers, as a change of clothes. Refused, she is as she was.</summary>
        internal void Replace(byte[] manifest, byte[] atlas)
        {
            fixed (byte* m = manifest, a = atlas)
                Check(Native.charamove_replace(figure, m, Size(manifest), a, Size(atlas)));
        }

        /// <summary>Its pointers hold until the package is replaced or the figure freed.</summary>
        internal Native.Layout Layout()
        {
            Native.Layout layout;
            Check(Native.charamove_layout(figure, &layout));
            return layout;
        }

        /// <summary>Moves her on. The frame's pointers hold until the next step.</summary>
        internal Native.Frame Step(double seconds)
        {
            Native.Frame frame;
            Check(Native.charamove_step(figure, seconds, &frame));
            return frame;
        }

        internal void Set(int number, float value) => Check(Native.charamove_set(figure, (uint)number, value));

        internal void SetSwitch(int which, bool on) => Check(Native.charamove_set_switch(figure, (uint)which, on ? 1u : 0u));

        internal void Rest() => Check(Native.charamove_rest(figure));

        internal void SetPointer(double x, double y, bool inside) => Check(Native.charamove_set_pointer(figure, x, y, inside ? 1u : 0u));

        internal void Blink() => Check(Native.charamove_blink(figure));

        internal void SetLoop(double seconds) => Check(Native.charamove_set_loop(figure, seconds));

        internal float BodyLiftLimit()
        {
            float limit;
            Check(Native.charamove_body_lift_limit(figure, &limit));
            return limit;
        }

        static UIntPtr Size(byte[] bytes) => (UIntPtr)(bytes?.Length ?? 0);

        static void Check(int status)
        {
            if (status == Native.Ok) return;
            throw new FigureException(status == Native.BadPackage, Native.Text(Native.charamove_last_error()));
        }
    }

    /// <summary>What the native library says went wrong.</summary>
    public sealed class FigureException : Exception
    {
        /// <summary>The bytes were not a figure package this player reads.</summary>
        public readonly bool BadPackage;

        internal FigureException(bool badPackage, string message) : base(message) => BadPackage = badPackage;
    }
}
