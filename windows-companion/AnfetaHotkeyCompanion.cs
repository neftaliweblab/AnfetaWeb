using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace AnfetaHotkeyCompanion
{
    public class CompanionConfig
    {
        public string appUrl = "https://anfeta-web.onrender.com/";
        public bool autoStart = true;
        public Dictionary<string, string> hotkeys = new Dictionary<string, string>();
    }

    internal static class NativeMethods
    {
        public const int WM_HOTKEY = 0x0312;
        public const uint MOD_ALT = 0x0001;
        public const uint MOD_CONTROL = 0x0002;
        public const uint MOD_SHIFT = 0x0004;
        public const uint MOD_WIN = 0x0008;
        public const uint MOD_NOREPEAT = 0x4000;

        public const int SW_MINIMIZE = 6;
        public const int SW_RESTORE = 9;
        public const int SW_SHOW = 5;
        public const int GWL_EXSTYLE = -20;
        public const int WS_EX_TOOLWINDOW = 0x00000080;
        public const uint ASFW_ANY = 0xFFFFFFFF;

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool AllowSetForegroundWindow(uint dwProcessId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        public static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool DestroyIcon(IntPtr hIcon);
    }

    internal class WindowCandidate
    {
        public IntPtr Hwnd;
        public string Title;
        public string ClassName;
        public string ProcessName;
        public int Score;
        public bool IsDedicated;
    }

    internal class SseClient
    {
        public TcpClient Tcp;
        public NetworkStream Stream;
        public readonly object WriteLock = new object();
        public bool Closed;
    }

    public class CompanionForm : Form
    {
        public const string Version = "1.0.1";
        public const int Port = 4822;
        private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunValueName = "ANFETA_Hotkey_Companion";

        private static readonly string[] ActionIds = new string[]
        {
            "toggle",
            "toggleSearchCalendar",
            "nextModule",
            "results",
            "calendar",
            "dailyProgress",
            "messages",
            "reminders"
        };

        private readonly string _configDir;
        private readonly string _configPath;
        private readonly object _stateLock = new object();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();

        private CompanionConfig _config;
        private readonly Dictionary<int, string> _idToAction = new Dictionary<int, string>();
        private readonly Dictionary<string, bool> _registered = new Dictionary<string, bool>();
        private readonly Dictionary<string, string> _errors = new Dictionary<string, string>();

        private NotifyIcon _trayIcon;
        private ToolStripMenuItem _autoStartItem;
        private TcpListener _listener;
        private bool _serverStarted = false;
        private volatile bool _running = true;
        private readonly List<SseClient> _sseClients = new List<SseClient>();
        private readonly object _sseLock = new object();

        private IntPtr _lastManagedHwnd = IntPtr.Zero;
        private string _pendingMode = null;
        private long _pendingModeTicks = 0;

        public CompanionForm()
        {
            _configDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ANFETA",
                "Companion"
            );
            _configPath = Path.Combine(_configDir, "config.json");

            ShowInTaskbar = false;
            WindowState = FormWindowState.Minimized;
            Opacity = 0;
            FormBorderStyle = FormBorderStyle.FixedToolWindow;
            Size = new Size(1, 1);
            Text = "ANFETA Hotkey Companion Helper";

            _config = LoadConfig();
            InitTrayIcon();
            CreateHandle();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            RegisterAllHotkeys();
            if (!_serverStarted)
            {
                _serverStarted = true;
                StartLocalServer();
            }
        }

        protected override void SetVisibleCore(bool value)
        {
            base.SetVisibleCore(false);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_HOTKEY)
            {
                int id = m.WParam.ToInt32();
                string action = null;
                lock (_stateLock)
                {
                    _idToAction.TryGetValue(id, out action);
                }
                if (!string.IsNullOrEmpty(action))
                {
                    ExecuteHotkeyAction(action);
                }
                return;
            }
            base.WndProc(ref m);
        }

        private CompanionConfig DefaultConfig()
        {
            CompanionConfig cfg = new CompanionConfig();
            cfg.appUrl = "https://anfeta-web.onrender.com/";
            cfg.autoStart = true;
            cfg.hotkeys = new Dictionary<string, string>();
            cfg.hotkeys["toggle"] = "Ctrl+Shift+8";
            cfg.hotkeys["toggleSearchCalendar"] = "Ctrl+Shift+9";
            cfg.hotkeys["nextModule"] = "Alt+Shift+M";
            cfg.hotkeys["results"] = "";
            cfg.hotkeys["calendar"] = "";
            cfg.hotkeys["dailyProgress"] = "";
            cfg.hotkeys["messages"] = "";
            cfg.hotkeys["reminders"] = "";
            return cfg;
        }

        private CompanionConfig LoadConfig()
        {
            CompanionConfig defaults = DefaultConfig();
            try
            {
                if (!File.Exists(_configPath))
                {
                    SaveConfigFile(defaults);
                    return defaults;
                }
                string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                CompanionConfig loaded = _json.Deserialize<CompanionConfig>(raw);
                if (loaded == null) return defaults;
                if (string.IsNullOrEmpty(loaded.appUrl) || !IsSafeHttpUrl(loaded.appUrl))
                {
                    loaded.appUrl = defaults.appUrl;
                }
                if (loaded.hotkeys == null)
                {
                    loaded.hotkeys = new Dictionary<string, string>();
                }
                foreach (string action in ActionIds)
                {
                    if (!loaded.hotkeys.ContainsKey(action))
                    {
                        loaded.hotkeys[action] = defaults.hotkeys[action];
                    }
                }
                return loaded;
            }
            catch
            {
                return defaults;
            }
        }

        private void SaveConfigFile(CompanionConfig cfg)
        {
            try
            {
                if (!Directory.Exists(_configDir))
                {
                    Directory.CreateDirectory(_configDir);
                }
                File.WriteAllText(_configPath, _json.Serialize(cfg), Encoding.UTF8);
            }
            catch { }
        }

        private bool IsSafeHttpUrl(string raw)
        {
            try
            {
                Uri uri = new Uri(raw.Trim());
                return uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps;
            }
            catch
            {
                return false;
            }
        }

        private void ApplyAutoStartRegistry(bool enabled)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true))
                {
                    if (key == null) return;
                    if (enabled)
                    {
                        string exePath = Application.ExecutablePath;
                        key.SetValue(RunValueName, "\"" + exePath + "\"");
                    }
                    else
                    {
                        if (key.GetValue(RunValueName) != null)
                        {
                            key.DeleteValue(RunValueName, false);
                        }
                    }
                }
            }
            catch { }
        }

        private void InitTrayIcon()
        {
            ContextMenuStrip menu = new ContextMenuStrip();

            ToolStripMenuItem toggleItem = new ToolStripMenuItem("Mostrar / Minimizar ANFETA");
            toggleItem.Click += delegate { HandleToggle(); };
            menu.Items.Add(toggleItem);

            ToolStripMenuItem switchItem = new ToolStripMenuItem("Alternar Buscador / Calendario");
            switchItem.Click += delegate { HandleModuleSwitch("toggle-search-calendar"); };
            menu.Items.Add(switchItem);

            ToolStripMenuItem openUrlItem = new ToolStripMenuItem("Abrir ANFETA Web");
            openUrlItem.Click += delegate { LaunchAnfetaApp(_config.appUrl); };
            menu.Items.Add(openUrlItem);

            menu.Items.Add(new ToolStripSeparator());

            _autoStartItem = new ToolStripMenuItem("Iniciar con Windows");
            _autoStartItem.CheckOnClick = true;
            _autoStartItem.Checked = _config.autoStart;
            _autoStartItem.Click += delegate
            {
                lock (_stateLock)
                {
                    _config.autoStart = _autoStartItem.Checked;
                    SaveConfigFile(_config);
                    ApplyAutoStartRegistry(_config.autoStart);
                }
            };
            menu.Items.Add(_autoStartItem);

            menu.Items.Add(new ToolStripSeparator());

            ToolStripMenuItem exitItem = new ToolStripMenuItem("Salir de ANFETA Atajos");
            exitItem.Click += delegate { ShutdownClean(); };
            menu.Items.Add(exitItem);

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = CreateTrayIcon();
            _trayIcon.Text = "ANFETA Atajos Globales v" + Version;
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { HandleToggle(); };
        }

        private Icon CreateTrayIcon()
        {
            using (Bitmap bmp = new Bitmap(32, 32))
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                using (SolidBrush bg = new SolidBrush(Color.FromArgb(12, 22, 36)))
                using (Pen border = new Pen(Color.FromArgb(56, 189, 248), 2.5f))
                {
                    g.FillEllipse(bg, 2, 2, 28, 28);
                    g.DrawEllipse(border, 2, 2, 28, 28);
                }
                using (Font font = new Font("Segoe UI", 16f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (SolidBrush fg = new SolidBrush(Color.FromArgb(56, 189, 248)))
                using (StringFormat sf = new StringFormat())
                {
                    sf.Alignment = StringAlignment.Center;
                    sf.LineAlignment = StringAlignment.Center;
                    g.DrawString("A", font, fg, new RectangleF(0, 1, 32, 32), sf);
                }
                IntPtr hIcon = bmp.GetHicon();
                try
                {
                    return (Icon)Icon.FromHandle(hIcon).Clone();
                }
                finally
                {
                    NativeMethods.DestroyIcon(hIcon);
                }
            }
        }

        private void UnregisterAllHotkeys()
        {
            if (!IsHandleCreated) return;
            foreach (int id in new List<int>(_idToAction.Keys))
            {
                try { NativeMethods.UnregisterHotKey(Handle, id); } catch { }
            }
            _idToAction.Clear();
        }

        private void RegisterAllHotkeys()
        {
            lock (_stateLock)
            {
                UnregisterAllHotkeys();
                _registered.Clear();
                _errors.Clear();

                int nextId = 100;
                foreach (string action in ActionIds)
                {
                    string combo = null;
                    _config.hotkeys.TryGetValue(action, out combo);
                    combo = (combo ?? "").Trim();
                    if (combo.Length == 0)
                    {
                        _registered[action] = false;
                        continue;
                    }

                    uint modifiers;
                    uint vk;
                    string parseError;
                    if (!TryParseHotkey(combo, out modifiers, out vk, out parseError))
                    {
                        _registered[action] = false;
                        _errors[action] = parseError;
                        continue;
                    }

                    int id = nextId++;
                    bool ok = NativeMethods.RegisterHotKey(Handle, id, modifiers | NativeMethods.MOD_NOREPEAT, vk);
                    if (ok)
                    {
                        _idToAction[id] = action;
                        _registered[action] = true;
                    }
                    else
                    {
                        _registered[action] = false;
                        _errors[action] = "El atajo " + combo + " está ocupado por otra aplicación de Windows.";
                    }
                }
            }
        }

        private static bool TryParseHotkey(string combo, out uint modifiers, out uint vk, out string error)
        {
            modifiers = 0;
            vk = 0;
            error = null;

            string[] parts = combo.Split(new char[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2)
            {
                error = "Incluye al menos un modificador (Ctrl, Alt o Shift) y una tecla.";
                return false;
            }

            string keyToken = null;
            foreach (string rawPart in parts)
            {
                string token = rawPart.Trim();
                string upper = token.ToUpperInvariant();
                if (upper == "CTRL" || upper == "CONTROL")
                {
                    modifiers |= NativeMethods.MOD_CONTROL;
                }
                else if (upper == "ALT")
                {
                    modifiers |= NativeMethods.MOD_ALT;
                }
                else if (upper == "SHIFT")
                {
                    modifiers |= NativeMethods.MOD_SHIFT;
                }
                else if (upper == "WIN" || upper == "META" || upper == "SUPER")
                {
                    modifiers |= NativeMethods.MOD_WIN;
                }
                else
                {
                    if (keyToken != null)
                    {
                        error = "Solo se admite una tecla principal en '" + combo + "'.";
                        return false;
                    }
                    keyToken = upper;
                }
            }

            if (modifiers == 0 || string.IsNullOrEmpty(keyToken))
            {
                error = "Combinación inválida: '" + combo + "'.";
                return false;
            }

            if (!TryMapVirtualKey(keyToken, out vk))
            {
                error = "Tecla no reconocida: '" + keyToken + "'.";
                return false;
            }

            return true;
        }

        private static bool TryMapVirtualKey(string token, out uint vk)
        {
            vk = 0;
            if (token.Length == 1)
            {
                char ch = token[0];
                if (ch >= 'A' && ch <= 'Z') { vk = (uint)ch; return true; }
                if (ch >= '0' && ch <= '9') { vk = (uint)ch; return true; }
            }
            if (token.StartsWith("F") && token.Length <= 3)
            {
                int fNum;
                if (int.TryParse(token.Substring(1), out fNum) && fNum >= 1 && fNum <= 24)
                {
                    vk = (uint)(0x6F + fNum);
                    return true;
                }
            }
            switch (token)
            {
                case "SPACE": vk = 0x20; return true;
                case "TAB": vk = 0x09; return true;
                case "ENTER": vk = 0x0D; return true;
                case "ESC":
                case "ESCAPE": vk = 0x1B; return true;
                case "LEFT": vk = 0x25; return true;
                case "UP": vk = 0x26; return true;
                case "RIGHT": vk = 0x27; return true;
                case "DOWN": vk = 0x28; return true;
                case "HOME": vk = 0x24; return true;
                case "END": vk = 0x23; return true;
                case "PAGEUP": vk = 0x21; return true;
                case "PAGEDOWN": vk = 0x22; return true;
                case "INSERT": vk = 0x2D; return true;
                case "DELETE": vk = 0x2E; return true;
                case "BACKSPACE": vk = 0x08; return true;
            }
            return false;
        }

        private void ExecuteHotkeyAction(string action)
        {
            if (action == "toggle")
            {
                HandleToggle();
                return;
            }
            if (action == "toggleSearchCalendar")
            {
                HandleModuleSwitch("toggle-search-calendar");
                return;
            }
            if (action == "nextModule")
            {
                HandleModuleSwitch("cycle");
                return;
            }
            HandleModuleSwitch(action);
        }

        private static readonly HashSet<string> AllowedBrowserProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "msedge",
            "chrome",
            "brave",
            "firefox",
            "opera",
            "vivaldi",
            "arc",
            "chromium"
        };

        private static string GetProcessNameSafe(IntPtr hWnd)
        {
            try
            {
                uint pid;
                NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
                if (pid == 0) return "";
                using (Process p = Process.GetProcessById((int)pid))
                {
                    return p.ProcessName ?? "";
                }
            }
            catch
            {
                return "";
            }
        }

        private WindowCandidate FindAnfetaWindow()
        {
            List<WindowCandidate> candidates = new List<WindowCandidate>();
            IntPtr selfHwnd = IsHandleCreated ? Handle : IntPtr.Zero;

            NativeMethods.EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (hWnd == selfHwnd) return true;
                if (!NativeMethods.IsWindowVisible(hWnd)) return true;

                int exStyle = NativeMethods.GetWindowLong(hWnd, NativeMethods.GWL_EXSTYLE);
                if ((exStyle & NativeMethods.WS_EX_TOOLWINDOW) != 0) return true;

                int len = NativeMethods.GetWindowTextLength(hWnd);
                if (len <= 0) return true;

                StringBuilder sb = new StringBuilder(len + 1);
                NativeMethods.GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString().Trim();
                if (title.Length == 0) return true;

                // Solo ventanas cuyo título pertenezca realmente a ANFETA Web (nunca chats ni editores)
                bool titleStartsWithAnfeta =
                    title.StartsWith("ANFETA", StringComparison.OrdinalIgnoreCase) ||
                    title.IndexOf("anfeta-web.", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!titleStartsWithAnfeta) return true;
                if (title.IndexOf("Hotkey Companion", StringComparison.OrdinalIgnoreCase) >= 0) return true;

                // Verificar estrictamente que el proceso sea un navegador web (excluye Antigravity, VS Code, Electron, Notion, etc.)
                string processName = GetProcessNameSafe(hWnd);
                if (string.IsNullOrEmpty(processName) || !AllowedBrowserProcesses.Contains(processName))
                {
                    return true;
                }

                StringBuilder cls = new StringBuilder(128);
                NativeMethods.GetClassName(hWnd, cls, cls.Capacity);
                string className = cls.ToString();

                bool isChromiumClass = className.IndexOf("Chrome_WidgetWin", StringComparison.OrdinalIgnoreCase) >= 0;
                bool isStandardBrowser =
                    title.EndsWith(" - Google Chrome", StringComparison.OrdinalIgnoreCase) ||
                    title.EndsWith(" - Brave", StringComparison.OrdinalIgnoreCase) ||
                    title.EndsWith(" - Microsoft Edge", StringComparison.OrdinalIgnoreCase) ||
                    title.EndsWith(" - Mozilla Firefox", StringComparison.OrdinalIgnoreCase) ||
                    title.EndsWith(" - Opera", StringComparison.OrdinalIgnoreCase) ||
                    title.EndsWith(" - Vivaldi", StringComparison.OrdinalIgnoreCase) ||
                    title.IndexOf(" - Perfil ", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    title.IndexOf(" - Profile ", StringComparison.OrdinalIgnoreCase) >= 0;

                bool isDedicated = isChromiumClass && !isStandardBrowser;
                int score = isDedicated ? 100 : (isChromiumClass ? 65 : 40);
                if (hWnd == _lastManagedHwnd) score += 25;

                candidates.Add(new WindowCandidate
                {
                    Hwnd = hWnd,
                    Title = title,
                    ClassName = className,
                    ProcessName = processName,
                    Score = score,
                    IsDedicated = isDedicated
                });
                return true;
            }, IntPtr.Zero);

            if (candidates.Count == 0) return null;
            candidates.Sort(delegate(WindowCandidate a, WindowCandidate b) { return b.Score.CompareTo(a.Score); });
            return candidates[0];
        }

        private void FocusWindowReliably(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !NativeMethods.IsWindow(hwnd)) return;

            if (NativeMethods.IsIconic(hwnd))
            {
                NativeMethods.ShowWindow(hwnd, NativeMethods.SW_RESTORE);
            }
            else
            {
                NativeMethods.ShowWindow(hwnd, NativeMethods.SW_SHOW);
            }

            NativeMethods.AllowSetForegroundWindow(NativeMethods.ASFW_ANY);
            IntPtr fg = NativeMethods.GetForegroundWindow();
            uint fgPid;
            uint targetPid;
            uint fgThread = fg != IntPtr.Zero ? NativeMethods.GetWindowThreadProcessId(fg, out fgPid) : 0;
            uint targetThread = NativeMethods.GetWindowThreadProcessId(hwnd, out targetPid);
            uint currentThread = NativeMethods.GetCurrentThreadId();

            bool attachedFg = false;
            bool attachedTarget = false;
            try
            {
                if (fgThread != 0 && fgThread != currentThread)
                {
                    attachedFg = NativeMethods.AttachThreadInput(currentThread, fgThread, true);
                }
                if (targetThread != 0 && targetThread != currentThread)
                {
                    attachedTarget = NativeMethods.AttachThreadInput(currentThread, targetThread, true);
                }
                NativeMethods.BringWindowToTop(hwnd);
                NativeMethods.SetForegroundWindow(hwnd);
            }
            finally
            {
                if (attachedTarget) NativeMethods.AttachThreadInput(currentThread, targetThread, false);
                if (attachedFg) NativeMethods.AttachThreadInput(currentThread, fgThread, false);
            }
        }

        private void HandleToggle()
        {
            WindowCandidate win = FindAnfetaWindow();
            if (win != null)
            {
                _lastManagedHwnd = win.Hwnd;
                IntPtr fg = NativeMethods.GetForegroundWindow();
                bool isForeground = (fg == win.Hwnd);
                bool isMinimized = NativeMethods.IsIconic(win.Hwnd);

                if (win.IsDedicated && isForeground && !isMinimized)
                {
                    NativeMethods.ShowWindow(win.Hwnd, NativeMethods.SW_MINIMIZE);
                }
                else
                {
                    FocusWindowReliably(win.Hwnd);
                }
                return;
            }

            string url;
            lock (_stateLock) { url = _config.appUrl; }
            LaunchAnfetaApp(url);
        }

        private void HandleModuleSwitch(string mode)
        {
            WindowCandidate win = FindAnfetaWindow();
            if (win != null)
            {
                _lastManagedHwnd = win.Hwnd;
                FocusWindowReliably(win.Hwnd);
                BroadcastModuleEvent(mode);
                return;
            }

            string baseUrl;
            lock (_stateLock) { baseUrl = _config.appUrl; }
            string initialView = (mode == "toggle-search-calendar" || mode == "cycle") ? "calendar" : mode;
            string trimmed = baseUrl.TrimEnd('/');
            LaunchAnfetaApp(trimmed + "/?view=" + Uri.EscapeDataString(initialView));
        }

        private void LaunchAnfetaApp(string url)
        {
            if (string.IsNullOrEmpty(url) || !IsSafeHttpUrl(url))
            {
                url = "https://anfeta-web.onrender.com/";
            }

            string browserExe = FindInstalledChromiumBrowser();
            try
            {
                if (!string.IsNullOrEmpty(browserExe))
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = browserExe;
                    psi.Arguments = "--app=\"" + url + "\"";
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                    return;
                }
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        private static string FindInstalledChromiumBrowser()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);

            string[] candidates = new string[]
            {
                Path.Combine(pf, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(pf86, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(local, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe")
            };

            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path)) return path;
            }
            return null;
        }

        private void BroadcastModuleEvent(string mode)
        {
            string payload = "data: " + _json.Serialize(new Dictionary<string, object>
            {
                { "type", "module" },
                { "mode", mode },
                { "ts", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }
            }) + "\n\n";
            byte[] bytes = Encoding.UTF8.GetBytes(payload);

            int delivered = 0;
            lock (_sseLock)
            {
                for (int i = _sseClients.Count - 1; i >= 0; i--)
                {
                    SseClient client = _sseClients[i];
                    if (client.Closed)
                    {
                        _sseClients.RemoveAt(i);
                        continue;
                    }
                    try
                    {
                        lock (client.WriteLock)
                        {
                            client.Stream.Write(bytes, 0, bytes.Length);
                            client.Stream.Flush();
                        }
                        delivered++;
                    }
                    catch
                    {
                        CloseSseClient(client);
                        _sseClients.RemoveAt(i);
                    }
                }
            }

            if (delivered == 0)
            {
                lock (_stateLock)
                {
                    _pendingMode = mode;
                    _pendingModeTicks = Environment.TickCount;
                }
            }
        }

        private void StartLocalServer()
        {
            Thread serverThread = new Thread(RunTcpServer);
            serverThread.IsBackground = true;
            serverThread.Start();

            Thread pingThread = new Thread(RunSseKeepAlive);
            pingThread.IsBackground = true;
            pingThread.Start();
        }

        private void RunSseKeepAlive()
        {
            byte[] ping = Encoding.UTF8.GetBytes(": ping\n\n");
            while (_running)
            {
                Thread.Sleep(20000);
                if (!_running) break;
                lock (_sseLock)
                {
                    for (int i = _sseClients.Count - 1; i >= 0; i--)
                    {
                        SseClient client = _sseClients[i];
                        if (client.Closed)
                        {
                            _sseClients.RemoveAt(i);
                            continue;
                        }
                        try
                        {
                            lock (client.WriteLock)
                            {
                                client.Stream.Write(ping, 0, ping.Length);
                                client.Stream.Flush();
                            }
                        }
                        catch
                        {
                            CloseSseClient(client);
                            _sseClients.RemoveAt(i);
                        }
                    }
                }
            }
        }

        private void RunTcpServer()
        {
            try
            {
                _listener = new TcpListener(IPAddress.Loopback, Port);
                _listener.Start();
            }
            catch
            {
                return;
            }

            while (_running)
            {
                try
                {
                    TcpClient client = _listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { HandleTcpClient(client); });
                }
                catch
                {
                    if (!_running) break;
                    Thread.Sleep(150);
                }
            }
        }

        private static bool IsAllowedOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return true;
            try
            {
                Uri uri = new Uri(origin);
                string host = uri.Host.ToLowerInvariant();
                if (host == "localhost" || host == "127.0.0.1") return true;
                if (uri.Scheme != Uri.UriSchemeHttps) return false;
                if (host == "anfeta-web.onrender.com" ||
                    host == "anfeta-web.vercel.app" ||
                    host == "anfeta-web-iota.vercel.app")
                {
                    return true;
                }
                if (host.EndsWith(".onrender.com") && host.Contains("anfeta")) return true;
                return false;
            }
            catch
            {
                return false;
            }
        }

        private void HandleTcpClient(TcpClient tcp)
        {
            bool keepOpenForSse = false;
            try
            {
                tcp.ReceiveTimeout = 5000;
                tcp.SendTimeout = 5000;
                NetworkStream stream = tcp.GetStream();

                string requestHeader = ReadHttpHeader(stream);
                if (string.IsNullOrEmpty(requestHeader)) return;

                string[] lines = requestHeader.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return;

                string[] requestLine = lines[0].Split(' ');
                if (requestLine.Length < 2) return;

                string method = requestLine[0].ToUpperInvariant();
                string rawPath = requestLine[1];
                int qIndex = rawPath.IndexOf('?');
                string path = qIndex >= 0 ? rawPath.Substring(0, qIndex) : rawPath;

                Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon > 0)
                    {
                        string k = lines[i].Substring(0, colon).Trim();
                        string v = lines[i].Substring(colon + 1).Trim();
                        headers[k] = v;
                    }
                }

                string origin = null;
                headers.TryGetValue("Origin", out origin);
                if (!IsAllowedOrigin(origin))
                {
                    WriteHttpJson(stream, 403, origin, new Dictionary<string, object>
                    {
                        { "ok", false },
                        { "error", "Origen no autorizado." }
                    });
                    return;
                }

                if (method == "OPTIONS")
                {
                    WriteCorsPreflight(stream, origin);
                    return;
                }

                string body = "";
                string contentLenStr;
                if (headers.TryGetValue("Content-Length", out contentLenStr))
                {
                    int contentLength;
                    if (int.TryParse(contentLenStr, out contentLength) && contentLength > 0 && contentLength <= 65536)
                    {
                        body = ReadExactBody(stream, contentLength);
                    }
                }

                if (method == "GET" && path == "/health")
                {
                    WriteHttpJson(stream, 200, origin, BuildHealthPayload());
                    return;
                }

                if (method == "GET" && path == "/events")
                {
                    tcp.ReceiveTimeout = Timeout.Infinite;
                    tcp.SendTimeout = 5000;
                    string sseHeader =
                        "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: text/event-stream; charset=utf-8\r\n" +
                        "Cache-Control: no-cache\r\n" +
                        "Connection: keep-alive\r\n" +
                        BuildCorsHeaders(origin) +
                        "\r\n";
                    byte[] headerBytes = Encoding.UTF8.GetBytes(sseHeader);
                    stream.Write(headerBytes, 0, headerBytes.Length);

                    string hello = "data: " + _json.Serialize(new Dictionary<string, object>
                    {
                        { "type", "ready" },
                        { "version", Version }
                    }) + "\n\n";
                    byte[] helloBytes = Encoding.UTF8.GetBytes(hello);
                    stream.Write(helloBytes, 0, helloBytes.Length);

                    string pendingToFlush = null;
                    lock (_stateLock)
                    {
                        if (!string.IsNullOrEmpty(_pendingMode) && Math.Abs(Environment.TickCount - _pendingModeTicks) < 4000)
                        {
                            pendingToFlush = _pendingMode;
                            _pendingMode = null;
                        }
                    }
                    if (!string.IsNullOrEmpty(pendingToFlush))
                    {
                        string flushPayload = "data: " + _json.Serialize(new Dictionary<string, object>
                        {
                            { "type", "module" },
                            { "mode", pendingToFlush },
                            { "ts", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }
                        }) + "\n\n";
                        byte[] flushBytes = Encoding.UTF8.GetBytes(flushPayload);
                        stream.Write(flushBytes, 0, flushBytes.Length);
                    }
                    stream.Flush();

                    SseClient sse = new SseClient { Tcp = tcp, Stream = stream };
                    lock (_sseLock)
                    {
                        _sseClients.Add(sse);
                    }
                    keepOpenForSse = true;
                    return;
                }

                if (method == "POST" && path == "/config")
                {
                    Dictionary<string, object> incoming = null;
                    try
                    {
                        incoming = _json.Deserialize<Dictionary<string, object>>(body);
                    }
                    catch { }

                    if (incoming == null)
                    {
                        WriteHttpJson(stream, 400, origin, new Dictionary<string, object>
                        {
                            { "ok", false },
                            { "error", "JSON inválido." }
                        });
                        return;
                    }

                    lock (_stateLock)
                    {
                        object rawUrl;
                        if (incoming.TryGetValue("appUrl", out rawUrl) && rawUrl is string)
                        {
                            string candidateUrl = ((string)rawUrl).Trim();
                            if (IsSafeHttpUrl(candidateUrl))
                            {
                                _config.appUrl = candidateUrl;
                            }
                        }

                        object rawAutoStart;
                        if (incoming.TryGetValue("autoStart", out rawAutoStart) && rawAutoStart is bool)
                        {
                            _config.autoStart = (bool)rawAutoStart;
                            ApplyAutoStartRegistry(_config.autoStart);
                            try
                            {
                                BeginInvoke((MethodInvoker)delegate
                                {
                                    if (_autoStartItem != null) _autoStartItem.Checked = _config.autoStart;
                                });
                            }
                            catch { }
                        }

                        object rawHotkeys;
                        if (incoming.TryGetValue("hotkeys", out rawHotkeys) && rawHotkeys is Dictionary<string, object>)
                        {
                            Dictionary<string, object> hkMap = (Dictionary<string, object>)rawHotkeys;
                            foreach (string action in ActionIds)
                            {
                                object val;
                                if (hkMap.TryGetValue(action, out val))
                                {
                                    _config.hotkeys[action] = val == null ? "" : val.ToString().Trim();
                                }
                            }
                        }

                        SaveConfigFile(_config);
                    }

                    Invoke((MethodInvoker)delegate { RegisterAllHotkeys(); });
                    WriteHttpJson(stream, 200, origin, BuildHealthPayload());
                    return;
                }

                if (method == "POST" && path == "/action")
                {
                    Dictionary<string, object> incoming = null;
                    try { incoming = _json.Deserialize<Dictionary<string, object>>(body); } catch { }
                    string action = incoming != null && incoming.ContainsKey("action") ? Convert.ToString(incoming["action"]) : "";
                    string mode = incoming != null && incoming.ContainsKey("mode") ? Convert.ToString(incoming["mode"]) : "";

                    if (action == "toggle")
                    {
                        BeginInvoke((MethodInvoker)delegate { HandleToggle(); });
                    }
                    else if (action == "module" && !string.IsNullOrEmpty(mode))
                    {
                        BeginInvoke((MethodInvoker)delegate { HandleModuleSwitch(mode); });
                    }
                    else if (action == "pause")
                    {
                        Invoke((MethodInvoker)delegate { UnregisterAllHotkeys(); });
                    }
                    else if (action == "resume")
                    {
                        Invoke((MethodInvoker)delegate { RegisterAllHotkeys(); });
                    }
                    else if (action == "shutdown")
                    {
                        WriteHttpJson(stream, 200, origin, new Dictionary<string, object> { { "ok", true } });
                        BeginInvoke((MethodInvoker)delegate { ShutdownClean(); });
                        return;
                    }

                    WriteHttpJson(stream, 200, origin, new Dictionary<string, object> { { "ok", true } });
                    return;
                }

                WriteHttpJson(stream, 404, origin, new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", "Ruta no encontrada." }
                });
            }
            catch { }
            finally
            {
                if (!keepOpenForSse)
                {
                    try { tcp.Close(); } catch { }
                }
            }
        }

        private Dictionary<string, object> BuildHealthPayload()
        {
            int clientsCount;
            lock (_sseLock) { clientsCount = _sseClients.Count; }
            WindowCandidate matched = FindAnfetaWindow();

            lock (_stateLock)
            {
                return new Dictionary<string, object>
                {
                    { "ok", true },
                    { "name", "ANFETA Hotkey Companion" },
                    { "version", Version },
                    { "port", Port },
                    { "appUrl", _config.appUrl },
                    { "autoStart", _config.autoStart },
                    { "hotkeys", new Dictionary<string, string>(_config.hotkeys) },
                    { "registered", new Dictionary<string, bool>(_registered) },
                    { "errors", new Dictionary<string, string>(_errors) },
                    { "sseClients", clientsCount },
                    { "anfetaWindowFound", matched != null },
                    { "matchedWindowTitle", matched != null ? matched.Title : "" },
                    { "matchedProcessName", matched != null ? matched.ProcessName : "" }
                };
            }
        }

        private static string ReadHttpHeader(NetworkStream stream)
        {
            MemoryStream ms = new MemoryStream();
            byte[] buf = new byte[1];
            int state = 0;
            while (ms.Length < 16384)
            {
                int n = stream.Read(buf, 0, 1);
                if (n <= 0) break;
                byte b = buf[0];
                ms.WriteByte(b);
                if (state == 0 && b == '\r') state = 1;
                else if (state == 1 && b == '\n') state = 2;
                else if (state == 2 && b == '\r') state = 3;
                else if (state == 3 && b == '\n') break;
                else state = (b == '\r') ? 1 : 0;
            }
            return Encoding.UTF8.GetString(ms.ToArray());
        }

        private static string ReadExactBody(NetworkStream stream, int length)
        {
            byte[] data = new byte[length];
            int offset = 0;
            while (offset < length)
            {
                int n = stream.Read(data, offset, length - offset);
                if (n <= 0) break;
                offset += n;
            }
            return Encoding.UTF8.GetString(data, 0, offset);
        }

        private static string BuildCorsHeaders(string origin)
        {
            string allowOrigin = string.IsNullOrEmpty(origin) ? "*" : origin;
            return
                "Access-Control-Allow-Origin: " + allowOrigin + "\r\n" +
                "Vary: Origin\r\n" +
                "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
                "Access-Control-Allow-Headers: Content-Type\r\n" +
                "Access-Control-Allow-Private-Network: true\r\n";
        }

        private static void WriteCorsPreflight(NetworkStream stream, string origin)
        {
            string resp =
                "HTTP/1.1 204 No Content\r\n" +
                BuildCorsHeaders(origin) +
                "Content-Length: 0\r\n" +
                "Connection: close\r\n\r\n";
            byte[] bytes = Encoding.UTF8.GetBytes(resp);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        private void WriteHttpJson(NetworkStream stream, int statusCode, string origin, object payload)
        {
            string statusText = statusCode == 200 ? "OK" : (statusCode == 400 ? "Bad Request" : (statusCode == 403 ? "Forbidden" : "Not Found"));
            string json = _json.Serialize(payload);
            byte[] bodyBytes = Encoding.UTF8.GetBytes(json);
            string header =
                "HTTP/1.1 " + statusCode + " " + statusText + "\r\n" +
                "Content-Type: application/json; charset=utf-8\r\n" +
                "Cache-Control: no-store\r\n" +
                BuildCorsHeaders(origin) +
                "Content-Length: " + bodyBytes.Length + "\r\n" +
                "Connection: close\r\n\r\n";
            byte[] headerBytes = Encoding.UTF8.GetBytes(header);
            stream.Write(headerBytes, 0, headerBytes.Length);
            stream.Write(bodyBytes, 0, bodyBytes.Length);
            stream.Flush();
        }

        private static void CloseSseClient(SseClient client)
        {
            client.Closed = true;
            try { client.Stream.Close(); } catch { }
            try { client.Tcp.Close(); } catch { }
        }

        private void ShutdownClean()
        {
            _running = false;
            try { if (_listener != null) _listener.Stop(); } catch { }
            lock (_sseLock)
            {
                foreach (SseClient client in _sseClients) CloseSseClient(client);
                _sseClients.Clear();
            }
            UnregisterAllHotkeys();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                _trayIcon = null;
            }
            Application.Exit();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _running = false;
                try { if (_listener != null) _listener.Stop(); } catch { }
                UnregisterAllHotkeys();
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                    _trayIcon = null;
                }
            }
            base.Dispose(disposing);
        }

        [STAThread]
        public static void Main(string[] args)
        {
            bool restart = false;
            if (args != null)
            {
                foreach (string a in args)
                {
                    if (string.Equals(a, "--restart", StringComparison.OrdinalIgnoreCase))
                    {
                        restart = true;
                    }
                }
            }

            if (restart)
            {
                TryShutdownPreviousInstance();
                Thread.Sleep(300);
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, @"Global\ANFETA_Hotkey_Companion_v1", out createdNew))
            {
                if (!createdNew)
                {
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new CompanionForm());
            }
        }

        private static void TryShutdownPreviousInstance()
        {
            try
            {
                using (TcpClient tcp = new TcpClient())
                {
                    IAsyncResult ar = tcp.BeginConnect(IPAddress.Loopback, Port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(500)) return;
                    tcp.EndConnect(ar);
                    string body = "{\"action\":\"shutdown\"}";
                    string req =
                        "POST /action HTTP/1.1\r\n" +
                        "Host: 127.0.0.1:" + Port + "\r\n" +
                        "Content-Type: application/json\r\n" +
                        "Content-Length: " + body.Length + "\r\n" +
                        "Connection: close\r\n\r\n" +
                        body;
                    byte[] bytes = Encoding.UTF8.GetBytes(req);
                    tcp.GetStream().Write(bytes, 0, bytes.Length);
                    tcp.GetStream().Flush();
                }
            }
            catch { }
        }
    }
}
