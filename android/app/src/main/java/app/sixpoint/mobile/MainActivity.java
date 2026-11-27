package app.sixpoint.mobile;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * Shell nativo do 6point.
 *
 * O conteúdo vem da versão web (Next.js) publicada, então nada da aplicação é
 * duplicado aqui. A única intervenção nativa é o botão "voltar": por padrão o
 * Capacitor encerra o app; aqui ele volta no histórico do site (que é SPA) e só
 * fecha o app quando não há mais para onde voltar.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Bridge bridge = getBridge();
                WebView webView = bridge != null ? bridge.getWebView() : null;

                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }

                // Sem histórico: devolve o evento ao sistema (fecha o app).
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }
}
