using System;
using System.Collections.Generic;

namespace Charamove
{
    /// <summary>A number that moves a figure: what it is with nothing setting it, and its range.</summary>
    public readonly struct FigureNumber
    {
        public readonly string Name;
        public readonly float Rest;
        public readonly float Min;
        public readonly float Max;

        internal FigureNumber(string name, float rest, float min, float max)
        {
            Name = name;
            Rest = rest;
            Min = min;
            Max = max;
        }
    }

    /// <summary>A switch of a figure, and how it stands with nothing setting it.</summary>
    public readonly struct FigureSwitch
    {
        public readonly string Name;
        public readonly bool Rest;

        internal FigureSwitch(string name, bool rest)
        {
            Name = name;
            Rest = rest;
        }
    }

    /// <summary>What moves a figure: docs/driver.json's numbers and switches, in its order, as the library lists them.</summary>
    public static unsafe class FigureParameters
    {
        static FigureNumber[] numbers;
        static FigureSwitch[] switches;
        static string[] unsupported;
        static Dictionary<string, int> numberAt;
        static Dictionary<string, int> switchAt;
        /// <summary>Why the library cannot be used: looked for once.</summary>
        static Exception fault;

        public static IReadOnlyList<FigureNumber> Numbers { get { Read(); return numbers; } }

        public static IReadOnlyList<FigureSwitch> Switches { get { Read(); return switches; } }

        /// <summary>A number's place in <see cref="Numbers"/>; -1 for a name there is none of.</summary>
        public static int NumberIndex(string name)
        {
            return Usable && name != null && numberAt.TryGetValue(name, out var i) ? i : -1;
        }

        /// <summary>A switch's place in <see cref="Switches"/>; -1 for a name there is none of.</summary>
        public static int SwitchIndex(string name)
        {
            return Usable && name != null && switchAt.TryGetValue(name, out var i) ? i : -1;
        }

        /// <summary>The names of the parts no frame carries (docs/engine-support.json): bit i of a frame's `missing` is the i-th.</summary>
        internal static string[] Unsupported { get { Read(); return unsupported; } }

        /// <summary>Whether the native library is there and of this package's version.</summary>
        internal static bool Usable
        {
            get
            {
                if (numbers != null) return true;
                if (fault != null) return false;
                try
                {
                    Load();
                    return true;
                }
                catch (Exception error) when (IsOfTheLibrary(error))
                {
                    fault = error;
                    return false;
                }
            }
        }

        /// <summary>Whether an error says that the library is not there, not for this machine or not of this version.</summary>
        public static bool IsOfTheLibrary(Exception error) =>
            error is DllNotFoundException || error is BadImageFormatException || error is EntryPointNotFoundException || error is InvalidOperationException;

        static void Read()
        {
            if (!Usable) throw fault;
        }

        static void Load()
        {
            var version = Native.charamove_abi_version();
            if (version != Native.AbiVersion)
                throw new InvalidOperationException($"The charamove_player library has interface {version}; this package needs {Native.AbiVersion}. Build both from the same commit.");

            Native.Switch* s;
            var count = (int)Native.charamove_switches(&s);
            var readSwitches = new FigureSwitch[count];
            var readSwitchAt = new Dictionary<string, int>(count);
            for (var i = 0; i < count; i++)
            {
                readSwitches[i] = new FigureSwitch(Native.Text(s[i].name), s[i].rest != 0);
                readSwitchAt[readSwitches[i].Name] = i;
            }

            byte** names;
            count = (int)Native.charamove_unsupported(&names);
            var readUnsupported = new string[count];
            for (var i = 0; i < count; i++) readUnsupported[i] = Native.Text(names[i]);

            Native.Number* n;
            count = (int)Native.charamove_numbers(&n);
            var readNumbers = new FigureNumber[count];
            var readNumberAt = new Dictionary<string, int>(count);
            for (var i = 0; i < count; i++)
            {
                readNumbers[i] = new FigureNumber(Native.Text(n[i].name), n[i].rest, n[i].min, n[i].max);
                readNumberAt[readNumbers[i].Name] = i;
            }

            (switches, switchAt, unsupported, numberAt) = (readSwitches, readSwitchAt, readUnsupported, readNumberAt);
            // Last: it is what says that all are read.
            numbers = readNumbers;
        }
    }
}
