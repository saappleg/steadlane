package now.steadlane.app.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import now.steadlane.app.data.PlaceSuggestion

internal enum class AddressEndpoint {
    PICKUP,
    DESTINATION,
}

@Composable
internal fun AddressLookup(
    label: String,
    onSearch: suspend (String) -> List<PlaceSuggestion>,
    resolve: suspend (PlaceSuggestion) -> PlaceSuggestion = { it },
    onSelectionChanged: (PlaceSuggestion?) -> Unit,
    modifier: Modifier = Modifier,
    endpoint: AddressEndpoint? = null,
    initialSelection: PlaceSuggestion? = null,
) {
    var query by rememberSaveable(label) { mutableStateOf("") }
    var selected by remember(label) { mutableStateOf<PlaceSuggestion?>(null) }
    var suggestions by remember(label) { mutableStateOf<List<PlaceSuggestion>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(initialSelection) {
        if (initialSelection != null && selected != initialSelection) {
            query = initialSelection.label
            selected = initialSelection
            suggestions = emptyList()
            error = null
        }
    }

    fun search() {
        val searchText = query.trim()
        if (searchText.length < 2 || loading) return
        error = null
        loading = true
        scope.launch {
            try {
                suggestions = onSearch(searchText)
                if (suggestions.isEmpty()) error = "No matching locations. Add a city or state and search again."
            } catch (cause: Exception) {
                error = cause.message ?: "Location search is unavailable. Try again."
                suggestions = emptyList()
            } finally {
                loading = false
            }
        }
    }

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = query,
            onValueChange = { value ->
                query = value.take(160)
                selected = null
                suggestions = emptyList()
                error = null
                onSelectionChanged(null)
            },
            label = {
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (endpoint != null) {
                        Surface(
                            modifier = Modifier.size(10.dp),
                            shape = CircleShape,
                            color = if (endpoint == AddressEndpoint.PICKUP) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                            border = if (endpoint == AddressEndpoint.DESTINATION) {
                                BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary)
                            } else null,
                        ) {}
                    }
                    Text(label)
                }
            },
            trailingIcon = {
                TextButton(
                    onClick = ::search,
                    modifier = Modifier.heightIn(min = 48.dp).semantics {
                        contentDescription = "Search $label locations"
                    },
                    enabled = query.trim().length >= 2 && !loading,
                ) {
                    Text(if (loading) "Searching" else "Search")
                }
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { search() }),
            enabled = !loading,
        )
        selected?.let { place ->
            Surface(
                color = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                ) {
                    Text(place.label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    TextButton(
                        onClick = {
                            selected = null
                            suggestions = emptyList()
                            onSelectionChanged(null)
                        },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text("Change") }
                }
            }
        }
        if (suggestions.isNotEmpty() && selected == null) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(1.dp),
            ) {
                if (suggestions.first().placeId.startsWith("gp_")) Text("Google Maps")
                suggestions.take(8).forEach { place ->
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics {
                                role = Role.Button
                                contentDescription = "Choose ${place.label}"
                            }
                            .clickable(enabled = !loading) {
                                val original = query
                                loading = true
                                scope.launch {
                                    try {
                                        val result = resolve(place)
                                        if (query != original) return@launch
                                        query = result.label
                                        selected = result
                                        suggestions = emptyList()
                                        error = null
                                        onSelectionChanged(result)
                                    } catch (cause: Exception) {
                                        error = cause.message ?: "Could not resolve this location."
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                        color = MaterialTheme.colorScheme.surfaceVariant,
                    ) {
                        Text(
                            place.label,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 13.dp),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            }
        }
        if (error != null) {
            Text(error.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
        }
    }
}
