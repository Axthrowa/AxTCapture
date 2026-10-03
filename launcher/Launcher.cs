using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using System.Drawing;

namespace AxTCapture
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string appDir = AppDomain.CurrentDomain.BaseDirectory;
            string nodePath = Path.Combine(appDir, "bin", "node.exe");
            if (!File.Exists(nodePath))
            {
                nodePath = "node";
            }

            string serverScript = Path.Combine(appDir, "server", "src", "index.js");
            if (!File.Exists(serverScript))
            {
                // Check if running from root directory
                if (File.Exists(Path.Combine(appDir, "src", "index.js")))
                {
                    serverScript = Path.Combine(appDir, "src", "index.js");
                }
                else
                {
                    MessageBox.Show("AxTCapture sunucu dosyası bulunamadı:\n" + serverScript, "AxTCapture Hatası", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
            }

            // Start backend server silently
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodePath;
            psi.Arguments = "\"" + serverScript + "\"";
            psi.WorkingDirectory = Path.GetDirectoryName(Path.GetDirectoryName(serverScript));
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            psi.WindowStyle = ProcessWindowStyle.Hidden;

            Process serverProcess = null;
            try
            {
                serverProcess = Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show("AxTCapture başlatılamadı:\n" + ex.Message, "Hata", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            // Clean kill on exit
            AppDomain.CurrentDomain.ProcessExit += (s, e) => {
                try { if (serverProcess != null && !serverProcess.HasExited) serverProcess.Kill(); } catch {}
            };

            // Wait 1.5s for port 38400 to bind, then open browser
            Thread.Sleep(1500);
            try
            {
                Process.Start(new ProcessStartInfo("http://localhost:38400") { UseShellExecute = true });
            }
            catch {}

            // Setup Tray Icon
            NotifyIcon trayIcon = new NotifyIcon();
            trayIcon.Text = "AxTCapture Pro Esports Studio";
            trayIcon.Icon = SystemIcons.Shield;
            trayIcon.Visible = true;

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem openItem = new ToolStripMenuItem("AxTCapture Stüdyoyu Aç", null, (s, e) => {
                Process.Start(new ProcessStartInfo("http://localhost:38400") { UseShellExecute = true });
            });
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            menu.Items.Add(openItem);

            menu.Items.Add("Klipler Klasörünü Aç", null, (s, e) => {
                string clipsDir = Path.Combine(appDir, "data", "clips");
                if (Directory.Exists(clipsDir))
                {
                    Process.Start("explorer.exe", clipsDir);
                }
            });

            menu.Items.Add(new ToolStripSeparator());

            menu.Items.Add("Çıkış Yap", null, (s, e) => {
                trayIcon.Visible = false;
                try { if (serverProcess != null && !serverProcess.HasExited) serverProcess.Kill(); } catch {}
                Application.Exit();
            });

            trayIcon.ContextMenuStrip = menu;
            trayIcon.DoubleClick += (s, e) => {
                Process.Start(new ProcessStartInfo("http://localhost:38400") { UseShellExecute = true });
            };

            trayIcon.ShowBalloonTip(3000, "AxTCapture Aktif", "Sıfır FPS kayıplı klip motoru çalışıyor. Kısayol: F8", ToolTipIcon.Info);

            Application.Run();
        }
    }
}
